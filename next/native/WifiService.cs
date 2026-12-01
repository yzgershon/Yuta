using Windows.Devices.Radios;
using Windows.Networking.Connectivity;
namespace Notch.Native;

internal static class WifiService
{
    public static async Task<object?> Read()
    {
        var radio=(await Radio.GetRadiosAsync()).FirstOrDefault(r=>r.Kind==RadioKind.WiFi);
        if(radio is null)return null;
        string? name=null;var connected=false;
        try { var profile=NetworkInformation.GetInternetConnectionProfile();if(profile?.IsWlanConnectionProfile==true) { connected=profile.GetNetworkConnectivityLevel()!=NetworkConnectivityLevel.None;try{name=profile.WlanConnectionProfileDetails.GetConnectedSsid();}catch{} } }catch{}
        return new {enabled=radio.State==RadioState.On,connected,name};
    }
    public static async Task Toggle()
    {
        var radio=(await Radio.GetRadiosAsync()).FirstOrDefault(r=>r.Kind==RadioKind.WiFi)??throw new InvalidOperationException("Wi-Fi is unavailable on this computer.");
        var result=await radio.SetStateAsync(radio.State==RadioState.On?RadioState.Off:RadioState.On);
        if(result!=RadioAccessStatus.Allowed)throw new InvalidOperationException("Windows did not allow this change. Open Wi-Fi settings to change it.");
    }
}
