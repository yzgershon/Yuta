using System.Diagnostics;
using System.Runtime.InteropServices;
using Windows.ApplicationModel;
using Windows.System;
namespace Notch.Native;

internal static class NativeUtilities
{
    [DllImport("user32.dll")]private static extern bool SetForegroundWindow(nint hwnd);
    [DllImport("user32.dll")]private static extern bool ShowWindowAsync(nint hwnd,int command);
    [DllImport("user32.dll")]private static extern bool IsIconic(nint hwnd);
    [DllImport("psapi.dll")]private static extern bool EmptyWorkingSet(nint process);
    [DllImport("kernel32.dll",SetLastError=true)]private static extern nint OpenProcess(uint access,bool inherit,int id);
    [DllImport("kernel32.dll")]private static extern bool CloseHandle(nint handle);
    internal static async Task OpenMedia(string source)
    {
        // Focus a currently running source. Never execute arbitrary SMTC metadata as a shell command.
        var executable=Path.GetFileNameWithoutExtension(source);
        if(executable.Length is >0 and <150&&executable.All(c=>char.IsLetterOrDigit(c)||c is '-' or '_' or '.')){
            foreach(var process in Process.GetProcessesByName(executable)){using(process){var window=process.MainWindowHandle;if(window==0)continue;if(IsIconic(window))ShowWindowAsync(window,9);if(SetForegroundWindow(window))return;}}
        }
        if(source.Contains('!')){
            var parts=source.Split('!',2);
            // Only entries belonging to the currently advertised installed package can be launched.
            var packages=new Windows.Management.Deployment.PackageManager().FindPackagesForUser("").Where(p=>p.Id.FamilyName==parts[0]);
            foreach(var package in packages){var entries=await package.GetAppListEntriesAsync();var entry=entries.FirstOrDefault(e=>e.AppUserModelId==source);if(entry is not null&&await entry.LaunchAsync())return;}
        }
        if(source.Contains("spotify",StringComparison.OrdinalIgnoreCase)&&await Launcher.LaunchUriAsync(new Uri("spotify:")))return;
        throw new InvalidOperationException("Windows could not bring this media source to the foreground");
    }
    internal static object OptimizeMemory()
    {
        // Trim accessible working sets. No process termination, standby-list purge or administrator elevation.
        long before=0,after=0;int trimmed=0,skipped=0;
        foreach(var process in Process.GetProcesses())using(process){try{if(process.Id is 0 or 4){skipped++;continue;}var memory=process.WorkingSet64;if(memory<16*1024*1024)continue;var handle=OpenProcess(0x0100|0x0400,false,process.Id);if(handle==0){skipped++;continue;}try{if(!EmptyWorkingSet(handle)){skipped++;continue;}process.Refresh();before+=memory;after+=process.WorkingSet64;trimmed++;}finally{CloseHandle(handle);}}catch{skipped++;}}
        return new{trimmed,skipped,reclaimedBytes=Math.Max(0,before-after),at=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()};
    }
}
