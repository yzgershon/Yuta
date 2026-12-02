using System.Runtime.InteropServices;
using Windows.Foundation.Metadata;
using Windows.UI.Notifications;

namespace Notch.Native;

// Read-only Windows policy. No notification content or preference changes.
internal sealed record NotificationPolicyState(bool PreviewAllowed,string WindowsMode,string Suppression);
internal static class NotificationPolicy
{
    [DllImport("shell32.dll")] private static extern int SHQueryUserNotificationState(out int state);
    internal static NotificationPolicyState Evaluate(int? mode,int? shellState,bool modeSupported=true)
    {
        var name=!modeSupported?"unsupported":mode switch {0=>"unrestricted",1=>"priority-only",2=>"alarms-only",_=>"unavailable"};
        if(modeSupported&&mode is 1 or 2)return new(false,name,"do-not-disturb");
        if(modeSupported&&mode is not 0)return new(false,name,"windows-policy-unavailable");
        // Earlier Windows versions expose only the documented shell suitability
        // check. An absent newer API is distinct from a supported API failing.
        return shellState switch {
            5=>new(true,name,""),
            1=>new(false,name,"locked-or-away"),
            2 or 3=>new(false,name,"fullscreen"),
            4=>new(false,name,"presentation"),
            6=>new(false,name,"quiet-time"),
            _=>new(false,name,"windows-policy-unavailable")
        };
    }
    internal static NotificationPolicyState Read()
    {
        int? mode=null,shellState=null;var modeSupported=true;
        try {
            modeSupported=ApiInformation.IsPropertyPresent("Windows.UI.Notifications.ToastNotificationManagerForUser","NotificationMode");
            if(modeSupported)mode=ReadMode();
        }catch {/* Fail closed if Windows cannot confirm its notification policy. */}
        try {if(SHQueryUserNotificationState(out var state)>=0)shellState=state;}catch {}
        return Evaluate(mode,shellState,modeSupported);
    }
    private static int ReadMode()=>(int)ToastNotificationManager.GetDefault().NotificationMode;
    internal static void Verify()
    {
        void Check(bool condition,string name){if(!condition)throw new InvalidOperationException(name);}
        Check(Evaluate(0,5).PreviewAllowed,"Unrestricted desktop allows previews");
        Check(!Evaluate(1,5).PreviewAllowed&&!Evaluate(2,5).PreviewAllowed,"Windows DND is respected");
        foreach(var state in new[]{1,2,3,4,6,7})Check(!Evaluate(0,state).PreviewAllowed,"Windows suppression is respected");
        Check(!Evaluate(null,5).PreviewAllowed&&!Evaluate(0,null).PreviewAllowed,"Unknown policy never bypasses Windows preferences");
        Check(Evaluate(null,5,false) is {PreviewAllowed:true,WindowsMode:"unsupported"},"An absent newer API uses the supported shell fallback");
        Check(!Evaluate(null,2,false).PreviewAllowed&&!Evaluate(null,null,false).PreviewAllowed,"The older fallback still requires shell acceptance");
        Console.WriteLine("{\"ok\":true,\"checks\":11,\"preferencesChanged\":false,\"notificationContentRead\":false}");
    }
}
