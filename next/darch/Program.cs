using System.Text.Json;
using System.Text.Json.Nodes;

namespace Notch.Darch;
internal static class Program
{
    private static readonly object Output = new();
    private static void Emit(object value) { lock (Output) Console.WriteLine(JsonSerializer.Serialize(value)); }
    public static async Task Main(string[] args)
    {
        Console.InputEncoding = System.Text.Encoding.UTF8;
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        if (args.Length < 1 || !Path.IsPathFullyQualified(args[0])) return;
        Directory.CreateDirectory(args[0]);
        using var service = new DarchService(args[0], args.Contains("--verify"));
        using var stop = new CancellationTokenSource();
        service.Changed += () => Emit(new { type = "state", data = service.Status });
        Emit(new { type = "state", data = service.Status });
        var poll = Task.Run(async () => {
            while (!stop.IsCancellationRequested) {
                try { if (service.Linked) await service.ReadAsync(); await Task.Delay(30000, stop.Token); }
                catch (OperationCanceledException) { break; }
            }
        });
        string? line;
        while ((line = await Console.In.ReadLineAsync()) != null)
        {
            string? id = null;
            try {
                if (line.Length > 32768) throw new InvalidOperationException("Request too large.");
                var input = JsonNode.Parse(line)!.AsObject(); id = input["id"]?.GetValue<string>();
                var command = input["command"]?.GetValue<string>();
                var body = input["args"] as JsonObject ?? new JsonObject();
                object? result = command switch {
                    "state" => service.Status,
                    "refresh" => await service.ReadAsync(),
                    "connect" => service.BeginConnect(),
                    "disconnect" => await service.DisconnectAsync(),
                    "frame" => await service.FrameAsync(),
                    "focus" => await service.FocusAsync(body),
                    "open" => Open(body["section"]?.GetValue<string>() ?? "today"),
                    _ => throw new InvalidOperationException("Unknown Darch command.")
                };
                Emit(new { type = "reply", id, ok = true, data = result });
            } catch (Exception e) { Emit(new { type = "reply", id, ok = false, error = e.Message }); }
        }
        stop.Cancel();
        try { await poll.WaitAsync(TimeSpan.FromSeconds(2)); } catch { }
    }
    private static object? Open(string section) { DarchService.OpenSection(section); return null; }
}
