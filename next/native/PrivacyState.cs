using Microsoft.Win32;
namespace Notch.Native;
internal static class PrivacyState
{
    internal sealed record Snapshot(bool Camera,bool Microphone);
    internal static Snapshot Read()=>new(Active("webcam"),Active("microphone"));
    private static bool Active(string capability){try{using var root=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\"+capability);return root is not null&&Visit(root,0);}catch{return false;}}
    private static bool Visit(RegistryKey key,int depth){long start=Convert.ToInt64(key.GetValue("LastUsedTimeStart",0L)),stop=Convert.ToInt64(key.GetValue("LastUsedTimeStop",0L));if(start>0&&start>stop)return true;if(depth>=2)return false;foreach(var name in key.GetSubKeyNames()){using var child=key.OpenSubKey(name);if(child is not null&&Visit(child,depth+1))return true;}return false;}
}
