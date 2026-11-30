using System.Diagnostics;
using System.IO.Pipes;
using System.Text;
using System.Text.Json.Nodes;

namespace Yuta.Services;

// Uses the existing local GatedSpace/Flow helper as a private, headless process.
// It never attaches to or stops the user's standalone GatedVoice session.
internal sealed class FlowDictation : IDisposable
{
    private Process? _child;
    private NamedPipeClientStream? _pipe;
    private StreamReader? _reader;
    private StreamWriter? _writer;
    private CancellationTokenSource? _lifetime;
    internal static string EnginePath => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "GatedSpace", "resources", "resources", "flow-dictation", "GatedSpace.Flow.exe");
    internal static bool Available => File.Exists(EnginePath) && File.Exists(Path.Combine(Path.GetDirectoryName(EnginePath)!, "ggml-base.en-q5_1.bin"));
    public async Task StartAsync()
    {
        if (!Available) throw new InvalidOperationException("Install GatedSpace with its local dictation engine to use voice in Yuta.");
        if (_child is not null) throw new InvalidOperationException("Dictation is already active.");
        _lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(4));
        var pipeName = "Yuta.Flow." + Environment.ProcessId + "." + Guid.NewGuid().ToString("N");
        try
        {
            var info = new ProcessStartInfo(EnginePath) { WorkingDirectory = Path.GetDirectoryName(EnginePath)!, UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true };
            info.ArgumentList.Add("--pipe"); info.ArgumentList.Add(pipeName);
            _child = Process.Start(info) ?? throw new InvalidOperationException("The local voice engine could not start.");
            _pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
            await _pipe.ConnectAsync(15000, _lifetime.Token);
            _reader = new StreamReader(_pipe, Encoding.UTF8, false, 4096, true);
            _writer = new StreamWriter(_pipe, new UTF8Encoding(false), 4096, true) { AutoFlush = true };
            var ready = await RequestAsync("status", 45);
            if (ready["protocol"]?.GetValue<int>() != 1 || ready["state"]?.GetValue<string>() != "ready") throw new InvalidOperationException("The local dictation engine is not ready.");
            await RequestAsync("start", 10);
        }
        catch { Dispose(); throw; }
    }
    public async Task<string> StopAsync()
    {
        try { var response = await RequestAsync("stop", 110); return response["text"]?.GetValue<string>() ?? ""; }
        finally { Dispose(); }
    }
    private async Task<JsonNode> RequestAsync(string command, int seconds)
    {
        if (_reader is null || _writer is null || _lifetime is null) throw new InvalidOperationException("No dictation is active.");
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(_lifetime.Token); timeout.CancelAfter(TimeSpan.FromSeconds(seconds));
        await _writer.WriteLineAsync(command.AsMemory(), timeout.Token);
        var line = await _reader.ReadLineAsync(timeout.Token);
        if (line is null || line.Length > 200_000) throw new InvalidOperationException("The local voice engine disconnected.");
        var value = JsonNode.Parse(line) ?? throw new InvalidOperationException("The voice engine returned no response.");
        if (value["error"] is not null) throw new InvalidOperationException(value["error"]!.GetValue<string>());
        return value;
    }
    public void Dispose()
    {
        _lifetime?.Cancel(); _lifetime?.Dispose(); _lifetime = null;
        _reader?.Dispose(); _writer?.Dispose(); _pipe?.Dispose(); _reader = null; _writer = null; _pipe = null;
        if (_child is { } child) { _child = null; try { child.StandardInput.Close(); if (!child.HasExited) child.Kill(); } catch { } child.Dispose(); }
    }
}
