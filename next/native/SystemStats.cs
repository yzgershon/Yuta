using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
namespace Notch.Native;

// Small in-process counters; avoids spawning PowerShell/WMI workers every poll.
internal sealed class SystemStats
{
    private ulong lastIdle,lastTotal;
    private long lastRx,lastTx;
    private DateTime lastAt=DateTime.UtcNow,lastDisk=DateTime.MinValue;
    private long diskFree,diskTotal;
    internal object Read()
    {
        double cpu=0; if(GetSystemTimes(out var idle,out var kernel,out var user)) {
            ulong total=kernel+user;
            if(lastTotal>0&&total>lastTotal)cpu=100d*(1-Math.Clamp((double)(idle-lastIdle)/(total-lastTotal),0,1));
            lastIdle=idle;lastTotal=total;
        }
        var mem=new MemoryStatus{Length=(uint)Marshal.SizeOf<MemoryStatus>()};
        if(!GlobalMemoryStatusEx(ref mem))throw new InvalidOperationException("Memory counters unavailable");
        long rx=0,tx=0;foreach(var net in NetworkInterface.GetAllNetworkInterfaces())try{if(net.OperationalStatus!=OperationalStatus.Up||net.NetworkInterfaceType==NetworkInterfaceType.Loopback)continue;var v=net.GetIPv4Statistics();rx+=v.BytesReceived;tx+=v.BytesSent;}catch{}
        var now=DateTime.UtcNow;var seconds=Math.Max(.001,(now-lastAt).TotalSeconds);
        double down=lastRx>0?Math.Max(0,rx-lastRx)/seconds:0,up=lastTx>0?Math.Max(0,tx-lastTx)/seconds:0;
        lastRx=rx;lastTx=tx;lastAt=now;
        if((now-lastDisk).TotalSeconds>=60){lastDisk=now;try{var drive=new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory)!);diskFree=drive.AvailableFreeSpace;diskTotal=drive.TotalSize;}catch{}}
        bool powerKnown=GetSystemPowerStatus(out var power);int? battery=powerKnown&&power.BatteryLifePercent<=100&&power.BatteryFlag!=128?power.BatteryLifePercent:null;
        return new{cpu,memoryUsed=mem.TotalPhysical-mem.AvailablePhysical,memoryTotal=mem.TotalPhysical,down,up,storageFree=diskFree,storageTotal=diskTotal,uptime=Environment.TickCount64/1000,battery,charging=powerKnown&&power.ACLineStatus==1};
    }
    [StructLayout(LayoutKind.Sequential)]private struct MemoryStatus{public uint Length,Load;public ulong TotalPhysical,AvailablePhysical,TotalPageFile,AvailablePageFile,TotalVirtual,AvailableVirtual,AvailableExtendedVirtual;}
    [StructLayout(LayoutKind.Sequential)]private struct PowerStatus{public byte ACLineStatus,BatteryFlag,BatteryLifePercent,SystemStatusFlag;public uint BatteryLifeTime,BatteryFullLifeTime;}
    [DllImport("kernel32.dll")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool GetSystemTimes(out ulong idle,out ulong kernel,out ulong user);
    [DllImport("kernel32.dll")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool GlobalMemoryStatusEx(ref MemoryStatus value);
    [DllImport("kernel32.dll")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool GetSystemPowerStatus(out PowerStatus value);
}
