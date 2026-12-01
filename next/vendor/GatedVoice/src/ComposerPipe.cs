using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;

namespace Flow;

/// <summary>Same-user, connection-owned dictation for the GatedSpace composer.</summary>
internal sealed class ComposerPipe : IDisposable
{
    private readonly Control _dispatcher = new();
    private readonly CancellationTokenSource _shutdown = new();
    private readonly Func<string, Task<object>> _command;
    public ComposerPipe(Func<string, Task<object>> command)
    {
        _command = command;
        _ = _dispatcher.Handle;
        _ = Task.Run(ListenAsync);
    }
    private Task<object> Invoke(string command)
    {
        var result = new TaskCompletionSource<object>(TaskCreationOptions.RunContinuationsAsynchronously);
        try { _dispatcher.BeginInvoke(async () => {
            try { result.TrySetResult(await _command(command)); }
            catch (Exception e) { result.TrySetResult(new { error = e.Message }); }
        }); }
        catch (Exception e) { result.TrySetException(e); }
        return result.Task;
    }
    private async Task ListenAsync()
    {
        var name = "GatedSpace.Flow." + Environment.UserName.ToLowerInvariant();
        while (!_shutdown.IsCancellationRequested)
        {
            try
            {
                using var pipe = new NamedPipeServerStream(name, PipeDirection.InOut, 1,
                    PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(_shutdown.Token);
                try
                {
                    using var reader = new StreamReader(pipe, Encoding.UTF8, false, 512, true);
                    using var writer = new StreamWriter(pipe, new UTF8Encoding(false), 512, true) { AutoFlush = true };
                    using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(_shutdown.Token);
                    lifetime.CancelAfter(TimeSpan.FromMinutes(5));
                    while (pipe.IsConnected && !lifetime.IsCancellationRequested)
                    {
                        string? line = await reader.ReadLineAsync(lifetime.Token);
                        if (line == null || line.Length > 128) break;
                        if (line is not ("status" or "start" or "stop" or "cancel")) break;
                        var result = await Invoke(line);
                        await writer.WriteLineAsync(JsonSerializer.Serialize(result));
                    }
                }
                finally { await Invoke("cancel"); }
            }
            catch (OperationCanceledException) { }
            catch { if (!_shutdown.IsCancellationRequested) await Task.Delay(1000); }
        }
    }
    public void Dispose() { _shutdown.Cancel(); _dispatcher.Dispose(); }
}
