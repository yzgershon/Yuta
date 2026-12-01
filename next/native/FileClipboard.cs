using System.Runtime.InteropServices;
using System.Text;
namespace Notch.Native;
internal static class FileClipboard
{
    [DllImport("user32.dll",SetLastError=true)] private static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")] private static extern bool CloseClipboard();
    [DllImport("user32.dll")] private static extern bool EmptyClipboard();
    [DllImport("user32.dll",SetLastError=true)] private static extern IntPtr SetClipboardData(uint format,IntPtr handle);
    [DllImport("kernel32.dll",SetLastError=true)] private static extern IntPtr GlobalAlloc(uint flags,nuint size);
    [DllImport("kernel32.dll")] private static extern IntPtr GlobalLock(IntPtr handle);
    [DllImport("kernel32.dll")] private static extern bool GlobalUnlock(IntPtr handle);
    [DllImport("kernel32.dll")] private static extern IntPtr GlobalFree(IntPtr handle);
    public static void Copy(string[] files)
    {
        if(files.Length is <1 or >500||files.Any(p=>!Path.IsPathFullyQualified(p)||!File.Exists(p)))throw new ArgumentException("Choose existing files to copy");
        var names=Encoding.Unicode.GetBytes(string.Join('\0',files)+"\0\0");
        var data=new byte[20+names.Length];BitConverter.GetBytes(20).CopyTo(data,0);BitConverter.GetBytes(1).CopyTo(data,16);names.CopyTo(data,20);
        IntPtr memory=GlobalAlloc(2,(nuint)data.Length);if(memory==IntPtr.Zero)throw new OutOfMemoryException();bool transferred=false,opened=false;
        try
        {
            IntPtr address=GlobalLock(memory);if(address==IntPtr.Zero)throw new InvalidOperationException("Could not prepare the file clipboard");
            try{Marshal.Copy(data,0,address,data.Length);}finally{GlobalUnlock(memory);}
            for(int i=0;i<12&&!opened;i++){opened=OpenClipboard(IntPtr.Zero);if(!opened)Thread.Sleep(40);}
            if(!opened||!EmptyClipboard())throw new InvalidOperationException("Another application is using the clipboard");
            if(SetClipboardData(15,memory)==IntPtr.Zero)throw new InvalidOperationException("Windows rejected the file clipboard");
            transferred=true;
        }
        finally{if(opened)CloseClipboard();if(!transferred)GlobalFree(memory);}
    }
}
