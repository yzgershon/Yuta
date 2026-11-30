using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace Yuta.Services;

// Explicitly started by Follow my voice. Measures short-lived amplitude only;
// samples are neither recorded nor retained or transmitted.
internal sealed class VoiceActivity : IDisposable
{
    private WasapiCapture? _capture;
    private long _lastSpeech;
    private double _floor = .003;
    private long _lastEvent;
    public event Action<bool, double>? Changed;
    public void Start()
    {
        if (_capture is not null) return;
        try
        {
            _capture = new WasapiCapture();
            _capture.DataAvailable += Samples;
            _capture.StartRecording();
        }
        catch { Dispose(); throw new InvalidOperationException("The microphone could not start. Check Windows microphone access and your input device."); }
    }
    private void Samples(object? sender, WaveInEventArgs e)
    {
        var capture = _capture; if (capture is null) return;
        var floating = capture.WaveFormat.Encoding == WaveFormatEncoding.IeeeFloat ||
            capture.WaveFormat is WaveFormatExtensible ext && ext.SubFormat == new Guid("00000003-0000-0010-8000-00aa00389b71");
        var bytes = capture.WaveFormat.BitsPerSample / 8;
        double energy = 0; var count = 0;
        for (var i = 0; i + bytes <= e.BytesRecorded; i += bytes)
        {
            double sample = floating && bytes == 4 ? BitConverter.ToSingle(e.Buffer, i) : bytes == 2 ? BitConverter.ToInt16(e.Buffer, i) / 32768d : 0;
            if (!double.IsFinite(sample)) continue; energy += sample * sample; count++;
        }
        var rms = Math.Sqrt(energy / Math.Max(1, count));
        var now = Environment.TickCount64;
        if (rms > Math.Max(.012, _floor * 3.5)) _lastSpeech = now;
        else _floor = _floor * .98 + Math.Min(.02, rms) * .02;
        if (now - _lastEvent < 70) return;
        _lastEvent = now; Changed?.Invoke(now - _lastSpeech < 230, rms);
    }
    public void Dispose()
    {
        var capture = _capture; _capture = null;
        if (capture is null) return;
        capture.DataAvailable -= Samples;
        try { capture.StopRecording(); } catch { }
        capture.Dispose(); Changed?.Invoke(false, 0);
    }
}
