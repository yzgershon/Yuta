using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;
using Windows.Storage.Streams;
namespace Notch.Native;

internal sealed class NotificationService : IDisposable
{
    private readonly Action<object> emit;
    private readonly SemaphoreSlim gate=new(1,1);
    private readonly Dictionary<uint,DateTimeOffset> seen=new();
    private readonly Dictionary<uint,int> contentVersions=new();
    private UiDispatcher? ui;
    private bool baseline,enabled,duringDoNotDisturb;
    private DateTimeOffset lastInboxSync;
    private string previousAccess="";
    internal NotificationService(Action<object> output){emit=output;}
    private static bool Packaged(){try{return !string.IsNullOrEmpty(Windows.ApplicationModel.Package.Current.Id.Name);}catch{return false;}}
    private string Access()
    {
        if(!Packaged())return "package-required";
        try{return UserNotificationListener.Current.GetAccessStatus() switch{UserNotificationListenerAccessStatus.Allowed=>"allowed",UserNotificationListenerAccessStatus.Denied=>"denied",_=>"permission-required"};}
        catch{return "unavailable";}
    }
    private void Report(string status,NotificationPolicyState policy,string code="")
    {
        var key=$"{status}:{enabled}:{policy}:{code}";if(key==previousAccess)return;previousAccess=key;
        emit(new{type="notificationAccess",data=new{status,enabled,diagnosticCode=code,policy.PreviewAllowed,policy.WindowsMode,policy.Suppression}});
    }
    internal async Task Configure(bool value,bool request,bool duringDnd)
    {
        await gate.WaitAsync();try{
            if(enabled!=value){baseline=false;seen.Clear();}
            enabled=value;
            duringDoNotDisturb=duringDnd;
            if(request&&value&&Packaged()){
                ui??=new UiDispatcher();
                await ui.Run(async()=>await UserNotificationListener.Current.RequestAccessAsync());
            }
            var policy=NotificationPolicy.Read(duringDoNotDisturb);
            if(!policy.PreviewAllowed){baseline=false;seen.Clear();}
            Report(Access(),policy);
        }finally{gate.Release();}
    }
    internal async Task CopyPrivate(string? text)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length>1500) throw new ArgumentException("Invalid clipboard text.");
        await gate.WaitAsync();
        try {
            if (!enabled || Access()!="allowed" || !NotificationPolicy.Read(duringDoNotDisturb).PreviewAllowed)
                throw new InvalidOperationException("Notification access is paused.");
            ui??=new UiDispatcher();
            await ui.Run(()=> {
                var data = new System.Windows.Forms.DataObject();
                data.SetData(System.Windows.Forms.DataFormats.UnicodeText, false, text);
                using var marker = new MemoryStream(new byte[]{1});
                data.SetData("ExcludeClipboardContentFromMonitorProcessing", false, marker);
                System.Windows.Forms.Clipboard.SetDataObject(data, true, 4, 50);
                return Task.FromResult(true);
            });
        } finally { gate.Release(); }
    }
    internal async Task Poll()
    {
        if(!await gate.WaitAsync(0))return;
        try{
            var access=Access();var policy=NotificationPolicy.Read(duringDoNotDisturb);Report(access,policy);
            if(!enabled||access!="allowed"||!policy.PreviewAllowed){baseline=false;seen.Clear();return;}
            var list=await UserNotificationListener.Current.GetNotificationsAsync(NotificationKinds.Toast);
            // Windows can return an empty list if access was revoked while the call was in flight.
            access=Access();
            if(access!="allowed"){baseline=false;seen.Clear();Report(access,policy);return;}
            var now=DateTimeOffset.UtcNow;
            var current=list.Where(x=>now-x.CreationTime<TimeSpan.FromDays(7)&&x.CreationTime<=now.AddSeconds(2))
                .OrderByDescending(x=>x.CreationTime).ThenByDescending(x=>x.Id).Take(100).ToArray();
            var live=current.ToDictionary(x=>x.Id,x=>x.CreationTime);
            var changed=!baseline||live.Count!=seen.Count||live.Any(x=>!seen.TryGetValue(x.Key,out var old)||old!=x.Value);
            var refreshContent=now-lastInboxSync>=TimeSpan.FromMinutes(1);
            var items=new List<object>();
            var previews=new List<object>();
            foreach(var item in current.Reverse())try{
                var existing=baseline&&seen.TryGetValue(item.Id,out var time)&&time==item.CreationTime;
                if(existing&&!refreshContent&&now-item.CreationTime>TimeSpan.FromSeconds(20))continue;
                var app=Clean(item.AppInfo?.DisplayInfo?.DisplayName,60);
                if(item.AppInfo?.PackageFamilyName==Windows.ApplicationModel.Package.Current.Id.FamilyName||app is "Notch" or "Notch Native")continue;
                var binding=item.Notification.Visual.GetBinding(KnownNotificationBindings.ToastGeneric);
                var elements=binding?.GetTextElements();
                bool IsAttribution(AdaptiveNotificationText element)=>element.Hints.TryGetValue("placement",out var place)&&string.Equals(place,"attribution",StringComparison.OrdinalIgnoreCase);
                var text=elements?.Where(x=>!IsAttribution(x)).Select(x=>Clean(x.Text,2400)).Where(x=>x.Length>0).ToArray()??Array.Empty<string>();
                if(text.Length==0)continue;
                var attribution=Clean(elements?.FirstOrDefault(IsAttribution)?.Text,120);
                var id=$"{item.Id}:{item.CreationTime.ToUnixTimeMilliseconds()}";
                var createdAt=item.CreationTime.ToUnixTimeMilliseconds();
                var lines=text.SelectMany(value=>value.Split('\n',StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries)).ToArray();
                if(lines.Length==0)continue;
                // Some sources send their entire message as the first text element.
                var longFirst=lines[0].Length>240;
                var title=longFirst?app:lines[0];
                var body=Clean(string.Join("\n",lines.Skip(longFirst?0:1)),2400);
                var packageFamily=Clean(item.AppInfo?.PackageFamilyName,150);
                var version=HashCode.Combine(app,packageFamily,attribution,title,body);
                if(existing&&contentVersions.TryGetValue(item.Id,out var previous)&&previous==version)continue;
                contentVersions[item.Id]=version;
                items.Add(new{id,app,packageFamily,attribution,title,body,createdAt});
                if(!baseline||now-item.CreationTime>TimeSpan.FromSeconds(20))continue;
                string? icon=null;
                try{
                    var logo=item.AppInfo?.DisplayInfo?.GetLogo(new Windows.Foundation.Size(48,48));
                    if(logo is not null){using var stream=await logo.OpenReadAsync();if(stream.Size is >0 and <262144){using var reader=new DataReader(stream);await reader.LoadAsync((uint)stream.Size);var bytes=new byte[(int)stream.Size];reader.ReadBytes(bytes);icon=$"data:image/png;base64,{Convert.ToBase64String(bytes)}";}}
                }catch{/* Notification content does not depend on its optional icon. */}
                previews.Add(new{id,app,packageFamily,attribution,title,body,icon,createdAt});
            }catch{/* One unavailable notification must not discard the rest. Contents are never logged. */}
            if(items.Count>0||previews.Count>0){
                access=Access();policy=NotificationPolicy.Read(duringDoNotDisturb);
                if(access!="allowed"||!policy.PreviewAllowed){baseline=false;seen.Clear();Report(access,policy);return;}
            }
            if(changed||refreshContent||items.Count>0){
                // Include every platform ID, even if the bounded content list omitted an older item.
                var activeIds=list.Select(x=>$"{x.Id}:{x.CreationTime.ToUnixTimeMilliseconds()}").ToArray();
                emit(new{type="notificationInbox",data=new{activeIds,items}});
                if(refreshContent)lastInboxSync=now;
            }
            foreach(var data in previews)emit(new{type="notification",data});
            baseline=true;
            seen.Clear();foreach(var entry in live)seen[entry.Key]=entry.Value;
            foreach(var id in contentVersions.Keys.Where(id=>!live.ContainsKey(id)).ToArray())contentVersions.Remove(id);
        }catch(Exception e){baseline=false;seen.Clear();Report("unavailable",NotificationPolicy.Read(duringDoNotDisturb),$"0x{e.HResult:X8}");}
        finally{gate.Release();}
    }
    private static string Clean(string? text,int max)=>new string((text??"").Replace("\r\n","\n").Where(c=>(!char.IsControl(c)||c=='\n')&&c is not ('\u202a' or '\u202b' or '\u202c' or '\u202d' or '\u202e' or '\u2066' or '\u2067' or '\u2068' or '\u2069')).Take(max).ToArray()).Trim();
    public void Dispose(){enabled=false;ui?.Dispose();}
}
