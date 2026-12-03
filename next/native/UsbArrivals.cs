using Windows.Devices.Enumeration;

namespace Notch.Native;

// GUID_DEVINTERFACE_USB_DEVICE identifies the physical USB device interface.
// EnumerationCompleted separates the starting inventory from later arrivals.
internal sealed class UsbArrivals : IDisposable
{
    private readonly DeviceWatcher watcher;
    private readonly HashSet<string> present = new(StringComparer.OrdinalIgnoreCase);
    private readonly object gate = new();
    private bool ready;
    private bool disposed;

    private UsbArrivals(Action<string> added)
    {
        const string selector = "System.Devices.InterfaceClassGuid:=\"{A5DCBF10-6530-11D2-901F-00C04FB951ED}\" AND System.Devices.InterfaceEnabled:=System.StructuredQueryType.Boolean#True";
        watcher = DeviceInformation.CreateWatcher(selector);
        watcher.Added += (_, device) =>
        {
            lock (gate)
            {
                if (disposed || !present.Add(device.Id) || !ready) return;
                var name = device.Name.Trim();
                added(name.Length == 0 ? "USB accessory" : name[..Math.Min(name.Length, 96)]);
            }
        };
        watcher.Removed += (_, item) => { lock (gate) present.Remove(item.Id); };
        watcher.Updated += (_, _) => { };
        watcher.EnumerationCompleted += (_, _) => { lock (gate) ready = true; };
        watcher.Start();
    }

    internal static UsbArrivals? Start(Action<string> added)
    {
        try { return new UsbArrivals(added); }
        catch (Exception) { return null; } // Some hosts cannot enumerate USB interfaces.
    }

    public void Dispose()
    {
        lock (gate) { disposed = true; present.Clear(); }
        if (watcher.Status is DeviceWatcherStatus.Started or DeviceWatcherStatus.EnumerationCompleted) watcher.Stop();
    }
}
