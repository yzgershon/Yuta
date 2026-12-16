using System.Management;
using System.Text.Json;
using System.Runtime.InteropServices;
using NAudio.CoreAudioApi;
using Windows.Devices.Bluetooth;
using Windows.Devices.Enumeration;
using Windows.Devices.Radios;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace Notch.Native;

internal static class Program
{
    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy=JsonNamingPolicy.CamelCase };
    private static readonly object OutputGate = new();
    private static readonly CancellationTokenSource Stop = new();
    private static readonly AudioEngine Audio = new();
    private static readonly NotificationService Notifications = new(Emit);
    private static GlobalSystemMediaTransportControlsSessionManager? MediaManager;
    private static readonly SemaphoreSlim MediaGate=new(1,1);
    private static GlobalSystemMediaTransportControlsSession? DisplayedSession;
    private static string ArtworkKey="";
    private static int ArtworkTries;
    private static string? Artwork;
    private static bool artworkSent;
    private static readonly SemaphoreSlim meterWake=new(0,1);
    private static readonly BluetoothService Bluetooth = new();
    private static readonly SystemStats Stats = new();
    private static volatile int MeterInterval=33;
    private static volatile int ServiceMultiplier=1;
    private static volatile bool MicrophoneActive;
    private static volatile bool MeterEnabled;
    private static void Emit(object value) { lock(OutputGate) Console.WriteLine(JsonSerializer.Serialize(value,Json)); }

    public static async Task Main(string[] startupArgs)
    {
        if(startupArgs.Contains("--audio-self-test")) { SpectrumMeter.Verify(); return; }
        if(startupArgs.Contains("--migration-self-test")) { LegacyProfile.Verify();return; }
        if(startupArgs.Contains("--notification-policy-self-test")) { NotificationPolicy.Verify();return; }
        if(startupArgs.Contains("--notification-policy-read")) { Emit(NotificationPolicy.Read(startupArgs.Contains("--during-do-not-disturb")));return; }
        Console.InputEncoding=System.Text.Encoding.UTF8;
        Console.OutputEncoding=new System.Text.UTF8Encoding(false);
        try { MediaManager=await GlobalSystemMediaTransportControlsSessionManager.RequestAsync(); }
        catch(Exception e) { Emit(new {type="error",service="media",error=e.Message}); }
        var fast=MonitorVolume();
        var stats=Loop(2000,()=>{Emit(new{type="stats",data=Stats.Read()});return Task.CompletedTask;});
        var levels=MonitorLevels();
        var media=Loop(800,ReadMedia);
        var notifications=Loop(1500,Notifications.Poll);
        var wifi=Loop(5000,async()=>Emit(new{type="wifi",data=await WifiService.Read()}));
        var privacy=Loop(2000,()=>{var state=PrivacyState.Read();MicrophoneActive=state.Microphone;Emit(new{type="privacy",data=state});return Task.CompletedTask;});
        var mixer=Loop(2000,()=> { Emit(new {type="mixer",data=Audio.ReadMixer()}); return Task.CompletedTask; });
        var slow=Loop(15000,()=> { ReadBrightness();return Task.CompletedTask; });
        using var brightnessEvents=DisplayControl.WatchBrightness(value=>Emit(new {type="brightness",data=value}));
        using var usb=UsbArrivals.Start(name=>Emit(new{type="usbAccessory",data=new{name}}));
        var bluetooth=Loop(1000,async()=>{if(Bluetooth.NeedsRead)await ReadBluetooth();});
        Emit(new {type="ready"});
        string? line;
        while((line=await Console.In.ReadLineAsync())!=null)
        {
            string? id=null;
            try
            {
                if(line.Length>65536) throw new InvalidOperationException("Command is too large");
                using var document=JsonDocument.Parse(line);
                var root=document.RootElement;
                id=root.GetProperty("id").GetString();
                var command=root.GetProperty("command").GetString();
                var args=root.TryGetProperty("args",out var supplied)?supplied:default;
                if(command=="context.site"){var requestId=id;var handle=args.GetProperty("handle").GetString()??"";_ =Task.Run(async()=>Emit(new {type="reply",id=requestId,ok=true,data=await BrowserSite.ReadAsync(handle)}));continue;}
                if(command=="explorer.windows"||command=="explorer.focus"){
                    var requestId=id;var handle=command=="explorer.focus"?args.GetProperty("handle").GetString():null;
                    var expected=command=="explorer.focus"?args.GetProperty("path").GetString()??"":"";
                    _=Task.Run(async()=>{try{Emit(new{type="reply",id=requestId,ok=true,data=await ExplorerWindows.Query(handle,expected)});}catch(Exception e){Emit(new{type="reply",id=requestId,ok=false,error=e.Message});}});
                    continue;
                }
                object? result=null;if(command=="legacy.clipboard")result=LegacyProfile.Clipboard();else if(command=="legacy.pocket")result=LegacyProfile.Pocket();else await Command(command??"",args);
                Emit(new {type="reply",id,ok=true,data=result});
            }
            catch(Exception e) { Emit(new {type="reply",id,ok=false,error=e.Message}); }
        }
        Stop.Cancel();
        try { await Task.WhenAll(fast,levels,media,slow,mixer,privacy,notifications,wifi,stats,bluetooth); } catch(OperationCanceledException) {}
        Notifications.Dispose();Bluetooth.Dispose();Audio.Dispose();
    }

    private static void WakeMeter()
    {
        try { meterWake.Release(); } catch(SemaphoreFullException) {}
    }
    private static async Task MonitorLevels()
    {
        // Anchor each deadline to a monotonic clock. A relative 33 ms delay
        // can round to 47 ms on Windows and otherwise compounds scheduling lag.
        var clock=System.Diagnostics.Stopwatch.StartNew();
        long next=0,lastReport=0;int quiet=0;
        while(!Stop.IsCancellationRequested)
        {
            if(!MeterEnabled&&!Audio.PrompterVoiceActive)
            {
                await meterWake.WaitAsync(Stop.Token);
                next=clock.ElapsedMilliseconds;quiet=0;
                continue;
            }
            var data=Audio.ReadLevels();
            var voice=Audio.ReadVoiceLevel(MicrophoneActive);
            if(voice>.00175f||Array.Exists(data,level=>level>.001f))quiet=0;
            else if(quiet<=30)quiet++;
            // Let the voice history drain, then send just a quiet heartbeat.
            if(quiet<=30||clock.ElapsedMilliseconds-lastReport>=1000)
            {
                Emit(new{type="levels",data,voice});lastReport=clock.ElapsedMilliseconds;
            }
            next+=MeterInterval;
            var now=clock.ElapsedMilliseconds;
            if(next<=now)next=now+MeterInterval;
            await Task.Delay((int)(next-now),Stop.Token);
        }
    }

    private static async Task MonitorVolume()
    {
        while(!Stop.IsCancellationRequested)
        {
            try { Emit(new {type="audio",data=Audio.Read()}); }
            catch(Exception e) { Emit(new {type="error",service="audio",error=e.Message}); }
            if(await Audio.WaitForVolumeChange(ServiceMultiplier,Stop.Token))
                await Task.Delay(12,Stop.Token); // Combine bursts from held volume keys.
        }
    }

    private static async Task Loop(int ms,Func<Task> run)
    {
        while(!Stop.IsCancellationRequested)
        {
            try { await run(); } catch(Exception e) { Emit(new {type="error",service="native",error=e.Message}); }
            await Task.Delay(ms*ServiceMultiplier,Stop.Token);
        }
    }

    // A paused browser tab can retain Windows' current-session slot while a
    // different player is actually running. Keep the visible session as the
    // target of transport actions so we cannot control a different player.
    private static GlobalSystemMediaTransportControlsSession? PlayingSession()
    {
        var manager=MediaManager;
        if(manager is null)return null;
        var preferred=manager.GetCurrentSession();
        static bool Playing(GlobalSystemMediaTransportControlsSession? session)
        {
            try {return session?.GetPlaybackInfo()?.PlaybackStatus==GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;}
            catch {return false;}
        }
        if(Playing(preferred))return preferred;
        return manager.GetSessions().FirstOrDefault(Playing)??preferred;
    }

    private static async Task ReadMedia()
    {
        if(!await MediaGate.WaitAsync(0))return;
        try
        {
            var current=PlayingSession();
            if(current is null) { DisplayedSession=null; ArtworkKey=""; Artwork=null; Emit(new {type="media",data=(object?)null}); return; }
            var props=await current.TryGetMediaPropertiesAsync();
            var playing=current.GetPlaybackInfo();
            var timeline=current.GetTimelineProperties();
            var key=$"{current.SourceAppUserModelId}\n{props.Title}\n{props.Artist}\n{props.AlbumTitle}";
            if(key!=ArtworkKey)
            {
                ArtworkKey=key; Artwork=null; ArtworkTries=0; artworkSent=false;
            }
            // Some players publish artwork after the text. A bad thumbnail
            // must not suppress the entire music event.
            if(Artwork is null && ArtworkTries<6)
            {
                ArtworkTries++;
                try {
                  if(props.Thumbnail is not null)
                  {
                    using var stream=await props.Thumbnail.OpenReadAsync();
                    if(stream.Size is >0 and <8_000_000)
                    {
                        using var reader=new DataReader(stream.GetInputStreamAt(0));
                        await reader.LoadAsync((uint)stream.Size);
                        var bytes=new byte[(int)stream.Size]; reader.ReadBytes(bytes);
                        Artwork=$"data:{(string.IsNullOrEmpty(stream.ContentType)?"image/png":stream.ContentType)};base64,{Convert.ToBase64String(bytes)}";
                    }
                  }
                }catch { Artwork=null; }
            }
            var position=timeline.Position.TotalSeconds;
            if(playing.PlaybackStatus==GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                position+=Math.Max(0,(DateTimeOffset.UtcNow-timeline.LastUpdatedTime).TotalSeconds);
            var duration=Math.Max(0,timeline.EndTime.TotalSeconds-timeline.StartTime.TotalSeconds);
            DisplayedSession=current;
            // Keep the large thumbnail off repeated transport/position reports.
            // A new helper or track always sends an initial image of its own.
            var reuseArtwork=artworkSent&&Artwork is not null;
            Emit(new {type="media",reuseArtwork,data=new {
                source=current.SourceAppUserModelId,title=props.Title,artist=props.Artist,album=props.AlbumTitle,
                artwork=reuseArtwork?null:Artwork,playing=playing.PlaybackStatus==GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
                position=Math.Clamp(position,0,Math.Max(0,duration)),duration,updatedAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                canSeek=playing.Controls.IsPlaybackPositionEnabled
            }});
            artworkSent=Artwork is not null;
        }
        catch(Exception e) { Emit(new {type="error",service="media",error=e.Message}); }
        finally { MediaGate.Release(); }
    }

    private static void ReadBrightness()
    {
        int? value=null;
        try { value=DisplayControl.Read(); } catch(Exception e){Emit(new{type="error",service="brightness",error=e.Message});}
        Emit(new {type="brightness",data=value});
    }

    private static async Task ReadBluetooth()
    {
        try{Emit(new{type="bluetooth",data=await Bluetooth.Read()});}
        catch(Exception e){Emit(new{type="error",service="bluetooth",error=e.Message});}
    }

    private static async Task Command(string name,JsonElement args)
    {
        switch(name)
        {
            case "wifi.toggle": await WifiService.Toggle();Emit(new{type="wifi",data=await WifiService.Read()});break;
            case "notifications.privateCopy":
                await Notifications.CopyPrivate(args.GetProperty("text").GetString());break;
            case "notifications.configure":
                await Notifications.Configure(args.GetProperty("enabled").GetBoolean(),
                    args.TryGetProperty("request",out var request)&&request.GetBoolean(),
                    args.TryGetProperty("duringDoNotDisturb",out var duringDnd)&&duringDnd.GetBoolean());
                break;
            case "bluetooth.refresh": await ReadBluetooth();break;
            case "runtime.meter": MeterEnabled=args.GetProperty("enabled").GetBoolean();Audio.SetMeterEnabled(MeterEnabled);if(MeterEnabled)WakeMeter();break;
            case "teleprompter.voice": Audio.SetPrompterVoice(args.GetProperty("enabled").GetBoolean());if(Audio.PrompterVoiceActive)WakeMeter();break;
            case "runtime.profile":
                string profile=args.GetProperty("profile").GetString()??"balanced";
                if(profile is not("saver" or "balanced" or "best"))throw new ArgumentException("Unknown performance profile");
                MeterInterval=profile=="saver"?100:profile=="best"?25:33;ServiceMultiplier=profile=="saver"?2:1;break;
            case "files.copy": FileClipboard.Copy(args.GetProperty("paths").EnumerateArray().Select(p=>p.GetString()??"").ToArray()); break;
            case "audio.volume": Audio.SetVolume(Math.Clamp(args.GetProperty("volume").GetDouble(),0,100)); break;
            case "audio.mute": Audio.ToggleMute(); break;
            case "audio.output": Audio.SetOutput(args.GetProperty("id").GetString()??""); break;
            case "audio.sessionVolume":case "audio.sessionMute":
                Audio.SetSession(args.GetProperty("id").GetString()??"",name=="audio.sessionVolume"?args.GetProperty("volume").GetDouble():null);
                Emit(new {type="mixer",data=Audio.ReadMixer()});break;
            case "runtime.monitor": DisplayControl.Select(args.GetProperty("x").GetInt32(),args.GetProperty("y").GetInt32());ReadBrightness();break;
            case "brightness.read": ReadBrightness();break;
            case "brightness.set": DisplayControl.Set(args.GetProperty("value").GetInt32());ReadBrightness();break;
            case "media.open": await NativeUtilities.OpenMedia(DisplayedSession?.SourceAppUserModelId??throw new InvalidOperationException("No active media session"));break;
            case "stats.optimize": Emit(new{type="memoryOptimization",data=NativeUtilities.OptimizeMemory()});break;
            case "bluetooth.toggle": await Bluetooth.Toggle();await ReadBluetooth();break;
            case "clipboard.paste": Paste(); break;
            case "media.playPause": case "media.next": case "media.previous": case "media.seek":
                var session=DisplayedSession??throw new InvalidOperationException("No active media session");
                var accepted=name switch {
                    "media.playPause"=>await session.TryTogglePlayPauseAsync(),
                    "media.next"=>await session.TrySkipNextAsync(),
                    "media.previous"=>await session.TrySkipPreviousAsync(),
                    _=>await session.TryChangePlaybackPositionAsync((long)(Math.Max(0,args.GetProperty("position").GetDouble())*TimeSpan.TicksPerSecond))
                };
                if(!accepted)throw new InvalidOperationException("The player did not accept this action");
                await ReadMedia(); break;
            default: throw new InvalidOperationException("Unsupported native command");
        }
    }

    [DllImport("user32.dll")]private static extern void keybd_event(byte vk,byte scan,uint flags,nuint extra);
    private static void Paste() { keybd_event(0x11,0,0,0); keybd_event(0x56,0,0,0); keybd_event(0x56,0,2,0); keybd_event(0x11,0,2,0); }
}
