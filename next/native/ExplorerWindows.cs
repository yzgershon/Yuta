using System.Globalization;
using System.Runtime.InteropServices;

namespace Notch.Native;

internal static class ExplorerWindows
{
    private sealed record ExplorerFolder(string Handle,string Path,string Title);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr handle,int command);
    private static void Release(object? value)
    {
        if(value!=null&&Marshal.IsComObject(value))Marshal.FinalReleaseComObject(value);
    }
    private static List<ExplorerFolder> List()
    {
        var result=new List<ExplorerFolder>();
        object? shell=null,windows=null;
        try
        {
            shell=Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application",true)!);
            windows=((dynamic)shell!).Windows();
            int count=Math.Min(128,Convert.ToInt32(((dynamic)windows).Count));
            for(int index=0;index<count;index++)
            {
                object? window=null,document=null,folder=null,self=null;
                try
                {
                    window=((dynamic)windows).Item(index);if(window==null)continue;
                    dynamic browser=window;
                    string exe=Convert.ToString(browser.FullName)??"";
                    if(!string.Equals(System.IO.Path.GetFileName(exe),"explorer.exe",StringComparison.OrdinalIgnoreCase))continue;
                    string location=Convert.ToString(browser.LocationURL)??"";
                    string path="";
                    if(Uri.TryCreate(location,UriKind.Absolute,out var uri)&&uri.IsFile)path=uri.LocalPath;
                    if(path==""){
                        document=browser.Document;folder=((dynamic)document).Folder;self=((dynamic)folder).Self;
                        path=Convert.ToString(((dynamic)self).Path)??"";
                    }
                    if(!System.IO.Path.IsPathFullyQualified(path))continue;
                    string handle=Convert.ToInt64(browser.HWND).ToString(CultureInfo.InvariantCulture);
                    string title=Convert.ToString(browser.LocationName)??"";
                    result.Add(new ExplorerFolder(handle,path,title));
                }
                catch(COMException){/* The Explorer window can close during enumeration. */}
                catch(Microsoft.CSharp.RuntimeBinder.RuntimeBinderException){/* Some virtual shell windows do not expose a file-system folder. */}
                finally{Release(self);Release(folder);Release(document);Release(window);}
            }
            return result;
        }
        finally{Release(windows);Release(shell);}
    }
    internal static Task<object> Query(string? handle,string expectedPath)
    {
        var result=new TaskCompletionSource<object>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread=new Thread(()=>{
            try{
                var windows=List();
                if(handle==null){result.SetResult(windows);return;}
                var folder=windows.Find(w=>w.Handle==handle&&string.Equals(w.Path,expectedPath,StringComparison.OrdinalIgnoreCase));
                if(folder==null)throw new InvalidOperationException("The Explorer window changed. Refresh and choose it again.");
                var hwnd=new IntPtr(long.Parse(folder.Handle,CultureInfo.InvariantCulture));
                if(IsIconic(hwnd))ShowWindowAsync(hwnd,9);
                if(!SetForegroundWindow(hwnd))throw new InvalidOperationException("Windows could not focus this Explorer window.");
                result.SetResult(true);
            }catch(Exception e){result.SetException(e);}
        }){IsBackground=true,Name="Yuta Explorer windows"};
        thread.SetApartmentState(ApartmentState.STA);thread.Start();
        return result.Task;
    }
}
