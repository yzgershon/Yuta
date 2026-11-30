using System.Runtime.InteropServices;
using Yuta.Services;

namespace Yuta;

public sealed partial class NotchForm
{
    private bool _detached;
    private int _panelWidth = PanelWidth;
    private VoiceActivity? _voiceActivity;
    private string? _conversionSource;
    private bool _conversionBusy;
    private readonly FlowDictation _dictation = new();
    private bool _dictationActive, _dictationBusy;
    private int _dictationGeneration;
    private bool _dictationShortcut;
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
    private object DetachWidget(bool detached)
    {
        if (!_expanded) return new { detached = false };
        _detached = detached;
        _retraction.Reset(false);
        if (detached)
        {
            _animation.Stop(); _visualSize = Size; _to = Size;
            var area = Screen.FromControl(this).WorkingArea;
            Location = new(Math.Clamp(Left, area.Left, Math.Max(area.Left, area.Right - Width)), Math.Clamp(Top + 70, area.Top, Math.Max(area.Top, area.Bottom - Height)));
            ApplyRegion(Size);
        }
        else RepositionPanel();
        return new { detached = _detached };
    }
    private object DragWidget()
    {
        if (!_expanded) return new { detached = false };
        if (!_detached) DetachWidget(true);
        if (!_smoke)
        {
            ReleaseCapture(); SendMessage(Handle, 0x00A1, new IntPtr(2), IntPtr.Zero);
            var area = Screen.FromControl(this).WorkingArea;
            Location = new(Math.Clamp(Left, area.Left, Math.Max(area.Left, area.Right - Width)), Math.Clamp(Top, area.Top, Math.Max(area.Top, area.Bottom - Height)));
        }
        return new { detached = _detached };
    }
    private object FollowVoice(bool active)
    {
        if (!active) { _voiceActivity?.Dispose(); _voiceActivity = null; return true; }
        if (_smoke) throw new InvalidOperationException("Microphone access is disabled in test mode.");
        _voiceActivity ??= new VoiceActivity();
        _voiceActivity.Changed -= VoiceActivityChanged;
        _voiceActivity.Changed += VoiceActivityChanged;
        _voiceActivity.Start(); return true;
    }
    private void VoiceActivityChanged(bool speaking, double level)
    {
        if (IsDisposed || Disposing || !IsHandleCreated) return;
        try { BeginInvoke(() => Emit("voiceActivity", new { speaking, level })); } catch (InvalidOperationException) { }
    }
    private async Task<object> StartDictationAsync()
    {
        if (_smoke) throw new InvalidOperationException("Microphone access is disabled in tests.");
        if (_dictationBusy || _dictationActive) throw new InvalidOperationException("Dictation is already active.");
        _dictationBusy = true; var generation = ++_dictationGeneration;
        try { await _dictation.StartAsync(); if (generation != _dictationGeneration) throw new OperationCanceledException(); _dictationActive = true; FollowVoice(true); return new { state = "listening" }; }
        catch { if (generation == _dictationGeneration) { _dictation.Dispose(); _dictationActive = false; } throw; }
        finally { _dictationBusy = false; }
    }
    private async Task<object> StopDictationAsync()
    {
        if (_dictationBusy) throw new InvalidOperationException("Dictation is busy.");
        _dictationBusy = true; _dictationActive = false; FollowVoice(false);
        try { return new { state = "done", text = await _dictation.StopAsync() }; }
        finally { _dictationBusy = false; }
    }
    private object CancelDictation()
    { _dictationGeneration++; _dictation.Dispose(); _dictationActive = false; FollowVoice(false); return true; }
    private async Task<bool> PasteDictationAsync(string text)
    {
        if (text.Length > 100_000) throw new ArgumentException("This transcript is too long.");
        if (_smoke || string.IsNullOrWhiteSpace(text)) return false;
        Clipboard.SetText(text); var target = _previousWindow;
        if (target == IntPtr.Zero || !Native.IsWindow(target)) throw new InvalidOperationException("Copied. Return to your text field and press Ctrl+V.");
        Expand(false); Native.SetForegroundWindow(target); await Task.Delay(150);
        if (Native.GetForegroundWindow() != target) throw new InvalidOperationException("Copied. Return to your text field and press Ctrl+V.");
        SendKeys.SendWait("^v"); return true;
    }
    private async Task<object?> PickConversionAsync()
    {
        if (_smoke) return null;
        _dialogOpen = true;
        try
        {
            using var picker = new OpenFileDialog { Title = "Choose an image or PDF", Filter = "Images and PDFs|*.png;*.jpg;*.jpeg;*.bmp;*.tif;*.tiff;*.pdf", CheckFileExists = true };
            if (picker.ShowDialog(this) != DialogResult.OK) return null;
            if (picker.FileName.StartsWith(@"\\", StringComparison.Ordinal)) throw new ArgumentException("Choose a file stored on this PC.");
            var metadata = await LocalConversion.DescribeAsync(picker.FileName);
            _conversionSource = picker.FileName; return metadata;
        }
        finally { _dialogOpen = false; }
    }
    private async Task<object?> RunConversionAsync(string format, int page)
    {
        if (_smoke) return null;
        if (_conversionBusy) throw new InvalidOperationException("A conversion is already running.");
        if (_conversionSource is null) throw new ArgumentException("Choose a file first.");
        if (!new[] { "PNG", "JPG", "BMP", "PDF" }.Contains(format)) throw new ArgumentException("Unsupported output format.");
        if (_conversionSource.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) && format == "PDF") throw new ArgumentException("Choose an image format for a PDF page.");
        _conversionBusy = true; _dialogOpen = true;
        try
        {
            var source = _conversionSource;
            var extension = format.ToLowerInvariant();
            using var save = new SaveFileDialog { Title = "Save converted file", Filter = $"{format} file|*.{extension}", DefaultExt = extension, AddExtension = true, OverwritePrompt = true, FileName = Path.GetFileNameWithoutExtension(source) + "-converted." + extension };
            if (save.ShowDialog(this) != DialogResult.OK) return null;
            await Task.Run(() => LocalConversion.ConvertAsync(source, save.FileName, format, page));
            return new { name = Path.GetFileName(save.FileName) };
        }
        finally { _conversionBusy = false; _dialogOpen = false; }
    }
}
