using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;
using Windows.Storage.Streams;
namespace Notch.Native;

internal sealed class NotificationService : IDisposable
{
    private readonly Action<object> emit;
    private readonly SemaphoreSlim gate=new(1,1);
    private readonly Dictionary<uint,DateTimeOffset> seen=new();
    private UiDispatcher? ui;
    private bool baseline,enabled,duringDoNotDisturb;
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
    internal async Task Poll()
    {
        if(!await gate.WaitAsync(0))return;
        try{
            var access=Access();var policy=NotificationPolicy.Read(duringDoNotDisturb);Report(access,policy);
            if(!enabled||access!="allowed"||!policy.PreviewAllowed){baseline=false;seen.Clear();return;}
            var list=await UserNotificationListener.Current.GetNotificationsAsync(NotificationKinds.Toast);
            var now=DateTimeOffset.UtcNow;
            foreach(var item in list.OrderBy(x=>x.CreationTime))try{
                if(seen.TryGetValue(item.Id,out var time)&&time==item.CreationTime)continue;
                seen[item.Id]=item.CreationTime;
                if(!baseline||now-item.CreationTime>TimeSpan.FromSeconds(20)||item.CreationTime>now.AddSeconds(2))continue;
                var app=Clean(item.AppInfo?.DisplayInfo?.DisplayName,60);
                if(item.AppInfo?.PackageFamilyName==Windows.ApplicationModel.Package.Current.Id.FamilyName||app is "Notch" or "Notch Native")continue;
                var binding=item.Notification.Visual.GetBinding(KnownNotificationBindings.ToastGeneric);
                var text=binding?.GetTextElements().Select(x=>x.Text).ToArray()??Array.Empty<string>();
                if(text.Length==0)continue;
                string? icon=null;
                try{
                    var logo=item.AppInfo?.DisplayInfo?.GetLogo(new Windows.Foundation.Size(48,48));
                    if(logo is not null){using var stream=await logo.OpenReadAsync();if(stream.Size is >0 and <262144){using var reader=new DataReader(stream);await reader.LoadAsync((uint)stream.Size);var bytes=new byte[(int)stream.Size];reader.ReadBytes(bytes);icon=$"data:image/png;base64,{Convert.ToBase64String(bytes)}";}}
                }catch{/* Notification content does not depend on its optional icon. */}
                emit(new{type="notification",data=new{id=$"{item.Id}:{item.CreationTime.ToUnixTimeMilliseconds()}",app,title=Clean(text[0],180),body=Clean(string.Join(" · ",text.Skip(1)),240),icon,createdAt=item.CreationTime.ToUnixTimeMilliseconds()}});
            }catch{/* One unavailable notification must not discard the rest. Contents are never logged. */}
            baseline=true;
            if(seen.Count>512){var keep=seen.OrderByDescending(x=>x.Value).Take(256).ToArray();seen.Clear();foreach(var entry in keep)seen[entry.Key]=entry.Value;}
        }catch(Exception e){Report("unavailable",NotificationPolicy.Read(duringDoNotDisturb),$"0x{e.HResult:X8}");}
        finally{gate.Release();}
    }
    private static string Clean(string? text,int max)=>new string((text??"").Where(c=>!char.IsControl(c)&&c is not ('\u202a' or '\u202b' or '\u202c' or '\u202d' or '\u202e' or '\u2066' or '\u2067' or '\u2068' or '\u2069')).Take(max).ToArray()).Trim();
    public void Dispose(){enabled=false;ui?.Dispose();}
}
