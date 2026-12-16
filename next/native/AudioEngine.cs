using NAudio.CoreAudioApi;
using NAudio.Dsp;
using NAudio.Wave;
using System.Runtime.InteropServices;
using System.Diagnostics;
using NAudio.CoreAudioApi.Interfaces;

namespace Notch.Native;

internal sealed class AudioEngine : IDisposable
{
    private readonly object Gate=new();
    private readonly MMDeviceEnumerator Devices=new();
    private MMDevice? Output;
    private MMDevice? InputMeter;
    private DateTime LastInputCheck=DateTime.MinValue;
    private WasapiCapture? PrompterCapture;
    private MMDevice? PrompterInput;
    public bool PrompterVoiceActive => PrompterCapture is not null;
    public void SetPrompterVoice(bool enabled)
    {
        lock(Gate)
        {
            if(enabled==PrompterVoiceActive)return;
            if(!enabled){ClosePrompter();return;}
            try { PrompterInput=Devices.GetDefaultAudioEndpoint(DataFlow.Capture,Role.Communications);PrompterCapture=new WasapiCapture(PrompterInput);PrompterCapture.StartRecording(); }
            catch { ClosePrompter();throw new InvalidOperationException("The microphone is unavailable. Check Windows microphone access or use timed scrolling."); }
        }
    }
    private void ClosePrompter(){if(PrompterCapture is not null){try{PrompterCapture.StopRecording();}catch{}PrompterCapture.Dispose();PrompterCapture=null;}PrompterInput?.Dispose();PrompterInput=null;}
    private WasapiLoopbackCapture? Capture;
    private readonly float[] Levels=new float[24];
    private SpectrumMeter Spectrum=new();
    private DateTime LastSamples=DateTime.MinValue;
    private DateTime LastDeviceCheck=DateTime.MinValue;
    private object[] DeviceList=Array.Empty<object>();
    private string OutputName="Audio output";
    private bool CaptureEnabled=false;
    public void SetMeterEnabled(bool enabled){lock(Gate){if(enabled==CaptureEnabled)return;CaptureEnabled=enabled;if(enabled&&Output!=null)StartCapture();else{CloseCapture();Array.Clear(Levels);}}}
    public float[] ReadLevels()
    {
        lock(Gate)
        {
            if((DateTime.UtcNow-LastSamples).TotalMilliseconds>180)for(int i=0;i<Levels.Length;i++)Levels[i]*=.65f;
            return Levels.ToArray();
        }
    }

    // Endpoint metering reads Windows' live level; it does not open a recording
    // stream or retain microphone audio. Only queried while another app uses it.
    public float ReadVoiceLevel(bool active)
    {
        lock(Gate)
        {
            if(!active&&!PrompterVoiceActive) { InputMeter?.Dispose(); InputMeter=null; return 0; }
            try {
                if(InputMeter is null||(DateTime.UtcNow-LastInputCheck).TotalSeconds>2) {
                    LastInputCheck=DateTime.UtcNow;
                    var device=Devices.GetDefaultAudioEndpoint(DataFlow.Capture,Role.Communications);
                    if(device.ID!=InputMeter?.ID) { InputMeter?.Dispose(); InputMeter=device; }
                    else device.Dispose();
                }
                return Math.Clamp(InputMeter.AudioMeterInformation.MasterPeakValue,0,1);
            } catch { return 0; }
        }
    }

    // The audio endpoint callback only wakes the reader. COM calls, pipe
    // writes and enumeration stay off the Windows audio callback thread.
    private readonly SemaphoreSlim volumeChanged=new(0,1);
    private AudioEndpointVolume? watchedVolume;
    private void VolumeChanged(AudioVolumeNotificationData _)
    {
        try { volumeChanged.Release(); } catch(SemaphoreFullException) {} catch(ObjectDisposedException) {}
    }
    private void UnwatchVolume()
    {
        if(watchedVolume is null)return;
        try { watchedVolume.OnVolumeNotification-=VolumeChanged; } catch {}
        watchedVolume=null;
    }
    internal Task<bool> WaitForVolumeChange(int multiplier,CancellationToken token) =>
        volumeChanged.WaitAsync((watchedVolume is null?250:1000)*multiplier,token);

    public object? Read()
    {
        lock(Gate)
        {
            if((DateTime.UtcNow-LastDeviceCheck).TotalSeconds>2)
            {
                LastDeviceCheck=DateTime.UtcNow;
                MMDevice? active=null;
                try { active=Devices.GetDefaultAudioEndpoint(DataFlow.Render,Role.Multimedia); } catch {}
                if(active?.ID!=Output?.ID)
                {
                    UnwatchVolume();CloseCapture();Output?.Dispose();Output=active;OutputName="Audio output";
                    if(Output!=null)
                    {
                        try
                        {
                            var endpoint=Output.AudioEndpointVolume;
                            endpoint.OnVolumeNotification+=VolumeChanged;
                            watchedVolume=endpoint;
                        } catch {} // Read periodically on drivers without callbacks.
                        if(CaptureEnabled)StartCapture();
                    }
                }
                else active?.Dispose();
                var items=new List<object>();
                // FriendlyName opens the endpoint property store. Cache it at
                // enumeration time instead of doing that expensive COM work on
                // every volume poll. Live volume/mute retain their fast cadence.
                foreach(var d in Devices.EnumerateAudioEndPoints(DataFlow.Render,DeviceState.Active)) {
                    try{var id=d.ID;var name=d.FriendlyName;var current=id==Output?.ID;if(current)OutputName=name;items.Add(new{id,name,active=current});}
                    finally{d.Dispose();}
                }
                DeviceList=items.ToArray();
            }
            if(Output is null)return null;
            if((DateTime.UtcNow-LastSamples).TotalMilliseconds>180) for(var i=0;i<Levels.Length;i++)Levels[i]*=.6f;
            return new {volume=Math.Round(Output.AudioEndpointVolume.MasterVolumeLevelScalar*100),muted=Output.AudioEndpointVolume.Mute,output=OutputName,devices=DeviceList,levels=Levels.ToArray()};
        }
    }

    private void StartCapture()
    {
        Array.Clear(Levels);LastSamples=DateTime.MinValue;Spectrum=new SpectrumMeter();
        try { Capture=new WasapiLoopbackCapture(Output); Capture.DataAvailable+=Samples; Capture.StartRecording(); }
        catch { CloseCapture(); }
    }
    private void Samples(object? sender,WaveInEventArgs e)
    {
        if(!Monitor.TryEnter(Gate))return;
        try
        {
            if(Capture is null||!ReferenceEquals(sender,Capture))return;
            var format=Capture.WaveFormat;
            var bytesPerSample=format.BitsPerSample/8;
            var floating=format.Encoding==WaveFormatEncoding.IeeeFloat||format is WaveFormatExtensible extended&&extended.SubFormat==new Guid("00000003-0000-0010-8000-00aa00389b71");
            var stride=bytesPerSample*format.Channels;
            if(stride<=0)return;
            LastSamples=DateTime.UtcNow;
            for(var offset=0;offset+stride<=e.BytesRecorded;offset+=stride)
            {
                float sample=0;
                for(var c=0;c<format.Channels;c++)
                {
                    var n=offset+c*bytesPerSample;
                    sample+=SpectrumMeter.Decode(e.Buffer,n,bytesPerSample,floating);
                }
                sample/=format.Channels;
                if(Spectrum.Push(sample,format.SampleRate) is { } bands) Array.Copy(bands,Levels,Levels.Length);
            }
        }
        finally { Monitor.Exit(Gate); }
    }
    public void SetVolume(double value) { lock(Gate) { if(Output is null)throw new InvalidOperationException("No audio output"); Output.AudioEndpointVolume.MasterVolumeLevelScalar=(float)(value/100); } }
    public void ToggleMute() { lock(Gate) { if(Output is null)throw new InvalidOperationException("No audio output"); Output.AudioEndpointVolume.Mute=!Output.AudioEndpointVolume.Mute; } }
    public object[] ReadMixer()
    {
        lock(Gate)
        {
            if(Output is null)return Array.Empty<object>();
            var result=new List<object>();
            Output.AudioSessionManager.RefreshSessions();
            var sessions=Output.AudioSessionManager.Sessions;
            for(var i=0;i<sessions.Count;i++)
            {
                using var session=sessions[i];
                try
                {
                    if(session.State==AudioSessionState.AudioSessionStateExpired)continue;
                    var title=session.DisplayName;
                    if(session.IsSystemSoundsSession)title="System sounds";
                    else try { using var process=Process.GetProcessById((int)session.GetProcessID);title=process.ProcessName; } catch {}
                    if(string.IsNullOrWhiteSpace(title))title="Audio application";
                    result.Add(new {id=session.GetSessionInstanceIdentifier,name=title,volume=Math.Round(session.SimpleAudioVolume.Volume*100),muted=session.SimpleAudioVolume.Mute,active=session.State==AudioSessionState.AudioSessionStateActive});
                }
                catch { /* A process may close between enumeration and access. */ }
            }
            return result.ToArray();
        }
    }
    public void SetSession(string id,double? volume)
    {
        lock(Gate)
        {
            if(Output is null)throw new InvalidOperationException("No audio output");
            Output.AudioSessionManager.RefreshSessions();
            var sessions=Output.AudioSessionManager.Sessions;
            for(var i=0;i<sessions.Count;i++)
            {
                using var session=sessions[i];
                if(session.GetSessionInstanceIdentifier!=id)continue;
                if(volume.HasValue)session.SimpleAudioVolume.Volume=(float)Math.Clamp(volume.Value/100,0,1);
                else session.SimpleAudioVolume.Mute=!session.SimpleAudioVolume.Mute;
                return;
            }
            throw new InvalidOperationException("This audio session has closed");
        }
    }
    public void SetOutput(string id)
    {
        using var device=Devices.GetDevice(id);
        if(device.State!=DeviceState.Active)throw new InvalidOperationException("Audio device is not active");
        var policy=(IPolicyConfig)new PolicyConfig();
        try { Marshal.ThrowExceptionForHR(policy.SetDefaultEndpoint(id,0)); Marshal.ThrowExceptionForHR(policy.SetDefaultEndpoint(id,1)); }
        finally { Marshal.ReleaseComObject(policy); }
        LastDeviceCheck=DateTime.MinValue;
    }
    private void CloseCapture() { if(Capture is null)return; Capture.DataAvailable-=Samples; try{Capture.StopRecording();}catch{} Capture.Dispose(); Capture=null; }
    public void Dispose() { lock(Gate) { ClosePrompter(); UnwatchVolume(); CloseCapture(); Output?.Dispose(); InputMeter?.Dispose(); Devices.Dispose(); volumeChanged.Dispose(); } }

    [ComImport,Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]private class PolicyConfig {}
    [ComImport,Guid("f8679f50-850a-41cf-9c72-430f290290c8"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig
    {
        void GetMixFormat(); void GetDeviceFormat(); void ResetDeviceFormat(); void SetDeviceFormat();
        void GetProcessingPeriod(); void SetProcessingPeriod(); void GetShareMode(); void SetShareMode();
        void GetPropertyValue(); void SetPropertyValue();
        [PreserveSig]int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)]string deviceId,int role);
        void SetEndpointVisibility();
    }
}
