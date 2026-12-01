using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;

namespace Flow;

/// <summary>Independent same-user display lease. Never acquires the composer pipe.</summary>
internal sealed class NotchPipe : IDisposable
{
    private readonly Control _dispatcher = new();
    private readonly CancellationTokenSource _shutdown = new();
    private readonly Func<string, Task<object>> _command;
    private readonly Func<object> _snapshot;
    private readonly Action<bool> _lease;
    public NotchPipe(Func<string, Task<object>> command, Func<object> snapshot, Action<bool> lease)
    {
        _command = command; _snapshot = snapshot; _lease = lease;
        _ = _dispatcher.Handle;
        _ = Task.Run(ListenAsync);
    }
    private Task<T> Invoke<T>(Func<Task<T>> action)
    {
        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        try { _dispatcher.BeginInvoke(async () => {
            try { done.TrySetResult(await action()); }
            catch (Exception e) { done.TrySetException(e); }
        }); } catch (Exception e) { done.TrySetException(e); }
        return done.Task;
    }
    private async Task ListenAsync()
    {
        while (!_shutdown.IsCancellationRequested)
        {
            try
            {
                using var pipe = new NamedPipeServerStream("Notch.Flow." + Environment.UserName.ToLowerInvariant(),
                    PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(_shutdown.Token);
                using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(_shutdown.Token);
                using var writer = new StreamWriter(pipe, new UTF8Encoding(false), 4096, true) { AutoFlush = true };
                using var reader = new StreamReader(pipe, Encoding.UTF8, false, 4096, true);
                using var writeLock = new SemaphoreSlim(1, 1);
                int pending = 0;
                async Task Send(object message)
                {
                    await writeLock.WaitAsync(lifetime.Token);
                    try { await writer.WriteLineAsync(JsonSerializer.Serialize(message).AsMemory(), lifetime.Token); }
                    finally { writeLock.Release(); }
                }
                await Invoke(() => { _lease(true); return Task.FromResult(true); });
                var frames = Task.Run(async () => {
                    try
                    {
                        string last = "";
                        while (!lifetime.IsCancellationRequested)
                        {
                            var state = await Invoke(() => Task.FromResult(_snapshot()));
                            var json = JsonSerializer.Serialize(state);
                            if (json != last) { await Send(new { type = "state", data = state }); last = json; }
                            await Task.Delay(40, lifetime.Token);
                        }
                    }
                    catch { lifetime.Cancel(); pipe.Close(); }
                });
                try
                {
                    while (!lifetime.IsCancellationRequested)
                    {
                        // Bounded input: ReadLineAsync alone could allocate unbounded memory.
                        var chars = new StringBuilder(); var one = new char[1];
                        while (await reader.ReadAsync(one.AsMemory(), lifetime.Token) > 0 && one[0] != '\n')
                        { if (chars.Length >= 512) throw new InvalidDataException("Command too long"); chars.Append(one[0]); }
                        if (chars.Length == 0) break;
                        using var json = JsonDocument.Parse(chars.ToString());
                        string id = json.RootElement.GetProperty("id").GetString() ?? "";
                        string command = json.RootElement.GetProperty("command").GetString() ?? "";
                        if (id.Length > 32) throw new InvalidDataException("Invalid request");
                        if (Interlocked.Increment(ref pending) > 4) throw new InvalidDataException("Too many pending commands");
                        // Stop can take time to transcribe; keep reading so Cancel remains responsive.
                        async Task Reply()
                        {
                            try
                            {
                                try { var data = await Invoke(() => _command(command)); await Send(new { type = "reply", id, ok = true, data }); }
                                catch (Exception e) { if (!lifetime.IsCancellationRequested) await Send(new { type = "reply", id, ok = false, error = e.Message }); }
                            }
                            catch { /* disconnected display; the engine retains ownership */ }
                            finally { Interlocked.Decrement(ref pending); }
                        }
                        _ = Reply();
                    }
                }
                finally
                {
                    lifetime.Cancel();
                    try { await frames; } catch { }
                    await Invoke(() => { _lease(false); return Task.FromResult(true); });
                }
            }
            catch (OperationCanceledException) { }
            catch { if (!_shutdown.IsCancellationRequested) await Task.Delay(500); }
        }
    }
    public void Dispose() { _shutdown.Cancel(); _dispatcher.Dispose(); }
}
