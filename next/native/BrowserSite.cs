using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Automation;

namespace Notch.Native;
internal static class BrowserSite
{
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    private static Task<object>? pending;
    private static readonly object Gate=new();
    private static object Unknown => new {known=false,host=(string?)null};
    public static async Task<object> ReadAsync(string handle)
    {
        if(!long.TryParse(handle,out var raw)||raw<=0)return Unknown;
        Task<object> job;lock(Gate){if(pending is {IsCompleted:false})return Unknown;job=pending=Task.Run(()=>Read(new IntPtr(raw)));}
        try{return await job.WaitAsync(TimeSpan.FromMilliseconds(1500));}catch{return Unknown;}
    }
    private static object Read(IntPtr window)
    {
        try{
            GetWindowThreadProcessId(window,out var pid);using var process=Process.GetProcessById((int)pid);
            if(!new[]{"chrome","msedge","brave","opera","vivaldi","firefox","arc"}.Contains(process.ProcessName.ToLowerInvariant()))return Unknown;
            var root=AutomationElement.FromHandle(window);if(root is null)return Unknown;
            var walker=TreeWalker.ControlViewWalker;var remaining=140;object? result=null;
            void Visit(AutomationElement parent,int depth){
                if(depth>8||remaining<=0||result is not null)return;
                for(var element=walker.GetFirstChild(parent);element is not null&&remaining-->0;element=walker.GetNextSibling(element)){
                    var current=element.Current;
                    // Never enter page documents or read page/password fields.
                    if(current.ControlType==ControlType.Document||current.IsPassword)continue;
                    if(current.ControlType==ControlType.Edit&&(current.AutomationId is "addressEditBox" or "urlbar-input" or "urlbar" or "omnibox"||current.Name is "Address and search bar" or "Search or enter address" or "Address field" or "Search with Google or enter address")){
                        if(current.HasKeyboardFocus){result=Unknown;return;}
                        if(element.TryGetCurrentPattern(ValuePattern.Pattern,out var pattern)){
                            var address=((ValuePattern)pattern).Current.Value;
                            string? host=null;if(address.Length<=8192&&!address.Any(char.IsWhiteSpace)&&Uri.TryCreate(address.Contains("://")?address:"https://"+address,UriKind.Absolute,out var uri)&&uri.Scheme is "http" or "https"&&uri.UserInfo.Length==0)host=uri.IdnHost;
                            result=new {known=true,host};return;
                        }
                    }
                    Visit(element,depth+1);if(result is not null)return;
                }
            }
            Visit(root,0);return result??Unknown;
        }catch{return Unknown;}
    }
}
