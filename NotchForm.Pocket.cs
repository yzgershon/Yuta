using Microsoft.Web.WebView2.Core;
using Yuta.Services;

namespace Yuta;

public sealed partial class NotchForm
{
    private void InitializePocketDrop()
    {
        _pill.AllowDrop = true;
        _pill.DragEnter += (_, e) =>
        {
            if (e.Data?.GetDataPresent(DataFormats.FileDrop) != true) return;
            e.Effect = DragDropEffects.Copy;
            Expand(true);
            Emit("navigate", "Pocket");
        };
        _pill.DragDrop += (_, e) =>
        {
            try
            {
                if (e.Data?.GetData(DataFormats.FileDrop) is not string[] paths) return;
                var items = _pocket.Add(paths);
                Expand(true); Emit("navigate", "Pocket"); Emit("pocketAdded", items);
            }
            catch (Exception error) { Emit("pocketError", error.Message); }
        };
    }
    private object ReceivePocketFiles(CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (_smoke) throw new InvalidOperationException("Real file drops are disabled in native smoke tests.");
        var objects = e.AdditionalObjects;
        if (objects.Count is 0 or > 16 || objects.Any(value => value is not CoreWebView2File))
            throw new ArgumentException("Drop up to 16 files from this computer.");
        return _pocket.Add(objects.Cast<CoreWebView2File>().Select(file => file.Path));
    }
    private async Task<bool> PastePocketFileAsync(string id)
    {
        if (_smoke) return true;
        var files = new System.Collections.Specialized.StringCollection { _pocket.Resolve(id) };
        Clipboard.SetFileDropList(files);
        var target = _previousWindow;
        if (target == IntPtr.Zero || !Native.IsWindow(target)) throw new InvalidOperationException("File copied. Return to your app and press Ctrl+V.");
        Expand(false); Native.SetForegroundWindow(target); await Task.Delay(150);
        if (Native.GetForegroundWindow() != target) throw new InvalidOperationException("File copied. Return to your app and press Ctrl+V.");
        SendKeys.SendWait("^v");
        return true;
    }
}
