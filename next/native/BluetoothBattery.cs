using System.Runtime.InteropServices;
using System.Text;
namespace Notch.Native;
internal static class BluetoothBattery
{
    [StructLayout(LayoutKind.Sequential)]private struct Info{public uint Size;public Guid Class;public uint DevInst;public IntPtr Reserved;}
    [StructLayout(LayoutKind.Sequential)]private struct Key{public Guid Format;public uint Id;public Key(string guid,uint id){Format=new Guid(guid);Id=id;}}
    // Standard device battery property, with the Windows HFP property fallback.
    private static readonly Key[] Keys={new("49cd1f76-5626-4b17-a4e8-18b4aa1a2213",10),new("104ea319-6ee2-4701-bd47-8ddbf425bbe5",2)};
    internal static Dictionary<string,int> Read()
    {
        var result=new Dictionary<string,int>(StringComparer.OrdinalIgnoreCase);
        foreach(var enumerator in new[]{"BTHENUM","BTHLEDEVICE"}){
            var set=SetupDiGetClassDevs(IntPtr.Zero,enumerator,IntPtr.Zero,6);if(set==new IntPtr(-1))continue;
            try{for(uint i=0;i<512;i++){
                var info=new Info{Size=(uint)Marshal.SizeOf<Info>()};if(!SetupDiEnumDeviceInfo(set,i,ref info))break;
                var id=new StringBuilder(1024);if(!SetupDiGetDeviceInstanceId(set,ref info,id,id.Capacity,out _))continue;
                foreach(var k in Keys){var key=k;var value=new byte[4];if(SetupDiGetDeviceProperty(set,ref info,ref key,out var type,value,(uint)value.Length,out var size,0)&&type==3&&size==1&&value[0]<=100){result[id.ToString()]=value[0];break;}}
            }}finally{SetupDiDestroyDeviceInfoList(set);}
        }
        return result;
    }
    internal static int? Match(Dictionary<string,int> readings,ulong address){var hex=address.ToString("X12");foreach(var item in readings)if(item.Key.Contains(hex,StringComparison.OrdinalIgnoreCase))return item.Value;return null;}
    [DllImport("setupapi.dll",CharSet=CharSet.Unicode,EntryPoint="SetupDiGetClassDevsW")]private static extern IntPtr SetupDiGetClassDevs(IntPtr guid,string enumerator,IntPtr parent,uint flags);
    [DllImport("setupapi.dll")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool SetupDiEnumDeviceInfo(IntPtr set,uint index,ref Info info);
    [DllImport("setupapi.dll",CharSet=CharSet.Unicode,EntryPoint="SetupDiGetDeviceInstanceIdW")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool SetupDiGetDeviceInstanceId(IntPtr set,ref Info info,StringBuilder value,int size,out uint required);
    [DllImport("setupapi.dll",EntryPoint="SetupDiGetDevicePropertyW")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool SetupDiGetDeviceProperty(IntPtr set,ref Info info,ref Key key,out uint type,byte[] value,uint size,out uint required,uint flags);
    [DllImport("setupapi.dll")][return:MarshalAs(UnmanagedType.Bool)]private static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
}
