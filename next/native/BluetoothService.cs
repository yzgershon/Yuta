using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.GenericAttributeProfile;
using Windows.Devices.Enumeration;
using Windows.Devices.Radios;
using Windows.Storage.Streams;
namespace Notch.Native;

internal sealed class BluetoothService : IDisposable
{
    private readonly SemaphoreSlim gate=new(1,1);
    private readonly Dictionary<ulong,(DateTimeOffset time,int? level)> battery=new();
    private UiDispatcher? ui;
    private readonly List<DeviceWatcher> watchers=new();
    private int changed=1;
    private DateTime lastRead=DateTime.MinValue;
    internal bool NeedsRead => Interlocked.Exchange(ref changed,0)==1||DateTime.UtcNow-lastRead>TimeSpan.FromSeconds(30);
    private void Watch(){if(watchers.Count>0)return;foreach(var query in new[]{BluetoothDevice.GetDeviceSelectorFromPairingState(true),BluetoothLEDevice.GetDeviceSelectorFromPairingState(true)})try{var watcher=DeviceInformation.CreateWatcher(query,new[]{"System.Devices.Aep.IsConnected","System.Devices.BatteryLife"});watcher.Added+=(_,_)=>Interlocked.Exchange(ref changed,1);watcher.Updated+=(_,_)=>Interlocked.Exchange(ref changed,1);watcher.Removed+=(_,_)=>Interlocked.Exchange(ref changed,1);watcher.Start();watchers.Add(watcher);}catch{}}
    private static readonly Guid BatteryService=new("0000180f-0000-1000-8000-00805f9b34fb"),BatteryLevel=new("00002a19-0000-1000-8000-00805f9b34fb");
    internal async Task<object?> Read()
    {
        await gate.WaitAsync();try{
            Watch();lastRead=DateTime.UtcNow;var cachedBatteries=BluetoothBattery.Read();
            var radio=(await Radio.GetRadiosAsync()).FirstOrDefault(r=>r.Kind==RadioKind.Bluetooth);
            if(radio is null)return null;
            var found=new Dictionary<ulong,(string id,string name,bool connected,int? battery)>();
            var classic=await DeviceInformation.FindAllAsync(BluetoothDevice.GetDeviceSelectorFromPairingState(true));
            foreach(var info in classic.Take(32)){
                using var device=await BluetoothDevice.FromIdAsync(info.Id);if(device is null)continue;
                bool connected=device.ConnectionStatus==BluetoothConnectionStatus.Connected;
                found[device.BluetoothAddress]=(info.Id,info.Name,connected,connected?BluetoothBattery.Match(cachedBatteries,device.BluetoothAddress):null);
            }
            var lowEnergy=await DeviceInformation.FindAllAsync(BluetoothLEDevice.GetDeviceSelectorFromPairingState(true));
            foreach(var info in lowEnergy.Take(32)){
                using var device=await BluetoothLEDevice.FromIdAsync(info.Id);if(device is null)continue;
                bool connected=device.ConnectionStatus==BluetoothConnectionStatus.Connected;
                int? level=connected?await ReadBattery(device):null;
                if(found.TryGetValue(device.BluetoothAddress,out var prior))found[device.BluetoothAddress]=(prior.id,prior.name,prior.connected||connected,level??prior.battery);
                else found[device.BluetoothAddress]=(info.Id,info.Name,connected,level);
            }
            if(battery.Count>64){var live=found.Keys.ToHashSet();foreach(var key in battery.Keys.Where(k=>!live.Contains(k)).ToArray())battery.Remove(key);}
            return new{enabled=radio.State==RadioState.On,devices=found.Values.OrderByDescending(d=>d.connected).ThenBy(d=>d.name).Select(d=>new{d.id,d.name,d.connected,d.battery,connectionControl="windows-settings"}).ToArray()};
        }finally{gate.Release();}
    }
    private async Task<int?> ReadBattery(BluetoothLEDevice device)
    {
        var now=DateTimeOffset.UtcNow;if(battery.TryGetValue(device.BluetoothAddress,out var cache)&&now-cache.time<TimeSpan.FromSeconds(45))return cache.level;
        int? level=null;
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(2));
        try{
            // Only already-connected devices are read; a battery check never connects a device.
            var result=await device.GetGattServicesForUuidAsync(BatteryService,BluetoothCacheMode.Cached).AsTask(timeout.Token);
            try{if(result.Status==GattCommunicationStatus.Success)foreach(var service in result.Services){
                var chars=await service.GetCharacteristicsForUuidAsync(BatteryLevel,BluetoothCacheMode.Cached).AsTask(timeout.Token);
                if(chars.Status!=GattCommunicationStatus.Success)continue;
                foreach(var characteristic in chars.Characteristics){var value=await characteristic.ReadValueAsync(BluetoothCacheMode.Cached).AsTask(timeout.Token);if(value.Status!=GattCommunicationStatus.Success||value.Value.Length!=1)continue;using var reader=DataReader.FromBuffer(value.Value);int raw=reader.ReadByte();if(raw<=100)level=raw;}
            }}finally{foreach(var service in result.Services)service.Dispose();}
        }catch{/* Many devices do not expose the standard battery service. Unknown stays unknown. */}
        battery[device.BluetoothAddress]=(now,level);return level;
    }
    internal async Task Toggle()
    {
        ui??=new UiDispatcher();var access=await ui.Run(async()=>await Radio.RequestAccessAsync());
        if(access!=RadioAccessStatus.Allowed)throw new InvalidOperationException("Windows has not allowed Bluetooth control");
        var radio=(await Radio.GetRadiosAsync()).FirstOrDefault(r=>r.Kind==RadioKind.Bluetooth)??throw new InvalidOperationException("No Bluetooth radio");
        if(await radio.SetStateAsync(radio.State==RadioState.On?RadioState.Off:RadioState.On)!=RadioAccessStatus.Allowed)throw new InvalidOperationException("Windows rejected the Bluetooth change");
    }
    public void Dispose(){foreach(var watcher in watchers)try{watcher.Stop();}catch{}watchers.Clear();ui?.Dispose();}
}
