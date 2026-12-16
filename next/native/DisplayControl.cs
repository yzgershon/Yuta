using System.Management;
using System.Runtime.InteropServices;
namespace Notch.Native;

// DDC/CI for the selected external monitor; WMI is a fallback only for the primary built-in panel.
internal static class DisplayControl
{
    [StructLayout(LayoutKind.Sequential)] private struct Point { public int X,Y; }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] private struct MonitorInfo { public int Size; public Rect Monitor,Work;public uint Flags;[MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string Device; }
    [StructLayout(LayoutKind.Sequential)] private struct Rect {public int Left,Top,Right,Bottom;}
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] private struct PhysicalMonitor {public nint Handle;[MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] public string Description;}
    [DllImport("user32.dll")] private static extern nint MonitorFromPoint(Point point,uint flags);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] [return:MarshalAs(UnmanagedType.Bool)] private static extern bool GetMonitorInfo(nint monitor,ref MonitorInfo info);
    [DllImport("dxva2.dll")] [return:MarshalAs(UnmanagedType.Bool)] private static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(nint monitor,out uint count);
    [DllImport("dxva2.dll")] [return:MarshalAs(UnmanagedType.Bool)] private static extern bool GetPhysicalMonitorsFromHMONITOR(nint monitor,uint count,[Out] PhysicalMonitor[] physical);
    [DllImport("dxva2.dll")] [return:MarshalAs(UnmanagedType.Bool)] private static extern bool DestroyPhysicalMonitors(uint count,PhysicalMonitor[] physical);
    [DllImport("dxva2.dll")] [return:MarshalAs(UnmanagedType.Bool)] private static extern bool GetMonitorBrightness(nint monitor,out uint min,out uint current,out uint max);
    [DllImport("dxva2.dll")] [return:MarshalAs(UnmanagedType.Bool)] private static extern bool SetMonitorBrightness(nint monitor,uint value);
    private static Point Target;
    private static string? panelInstance;

    // Only forward events from the WMI panel selected by the latest read.
    // External DDC/CI displays keep their existing independent read path.
    internal static IDisposable? WatchBrightness(Action<int> report)
    {
        ManagementEventWatcher? watcher=null;
        try
        {
            watcher=new ManagementEventWatcher(@"root\WMI","SELECT * FROM WmiMonitorBrightnessEvent");
            watcher.EventArrived+=(_,evt)=>{
                try
                {
                    using var item=evt.NewEvent;
                    if(item["Brightness"] is not byte level||level>100||item["Active"] is false)return;
                    var instance=item["InstanceName"] as string;
                    lock(Gate)
                    {
                        if(panelInstance is null||!string.Equals(instance,panelInstance,StringComparison.OrdinalIgnoreCase))return;
                    }
                    report(level);
                }
                catch {} // A removed monitor may invalidate an event in flight.
            };
            watcher.Start();return watcher;
        }
        catch
        {
            watcher?.Dispose();return null;
        }
    }
    private static readonly object Gate=new();
    internal static void Select(int x,int y){lock(Gate){panelInstance=null;Target=new Point{X=Math.Clamp(x,-64000,64000),Y=Math.Clamp(y,-64000,64000)};}}
    internal static int? Read(){lock(Gate)return Access(null);}
    internal static void Set(int value){lock(Gate)if(Access(Math.Clamp(value,0,100)) is null)throw new InvalidOperationException("The selected display does not expose brightness controls. Enable DDC/CI in its monitor menu if supported.");}
    private static int? Access(int? value)
    {
        if(value is null)panelInstance=null;
        nint monitor=MonitorFromPoint(Target,2);var info=new MonitorInfo{Size=Marshal.SizeOf<MonitorInfo>(),Device=""};GetMonitorInfo(monitor,ref info);
        if(GetNumberOfPhysicalMonitorsFromHMONITOR(monitor,out var count)&&count is >0 and <=16){var physical=new PhysicalMonitor[count];if(GetPhysicalMonitorsFromHMONITOR(monitor,count,physical))try{foreach(var p in physical){if(!GetMonitorBrightness(p.Handle,out var min,out var current,out var max)||max<=min)continue;if(value is not null){var brightness=min+(uint)Math.Round(value.Value/100.0*(max-min));if(!SetMonitorBrightness(p.Handle,brightness))throw new InvalidOperationException("The display rejected the brightness change");current=brightness;}return (int)Math.Round((current-min)*100.0/(max-min));}}finally{DestroyPhysicalMonitors(count,physical);}}
        if((info.Flags&1)==0)return null;
        try {if(value is not null){using var q=new ManagementObjectSearcher(@"root\WMI","SELECT * FROM WmiMonitorBrightnessMethods WHERE Active=TRUE");using var results=q.Get();foreach(ManagementObject m in results){using(m){m.InvokeMethod("WmiSetBrightness",new object[]{1u,(byte)value.Value});return value;}}return null;}
            using var query=new ManagementObjectSearcher(@"root\WMI","SELECT CurrentBrightness, InstanceName FROM WmiMonitorBrightness WHERE Active=TRUE");using var readings=query.Get();foreach(ManagementObject m in readings){using(m){panelInstance=m["InstanceName"] as string;return Convert.ToInt32(m["CurrentBrightness"]);}}}
        catch(ManagementException){return null;}return null;
    }
}
