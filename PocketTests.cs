using Yuta.Services;

namespace Yuta;

internal static class PocketTests
{
    internal static void Run(Action<string, Func<bool>> check, string root)
    {
        var folder = Path.Combine(root, "pocket-fixtures"); Directory.CreateDirectory(folder);
        var source = Path.Combine(folder, "A file & notes.txt"); File.WriteAllText(source, "original content");
        var shelf = new FilePocket(folder);
        check("Pocket persists encrypted references without moving originals", () =>
        {
            var first = shelf.Add(new[] { source });
            return first.Count == 1 && first[0].Available && first[0].Name == "A file & notes.txt"
                && new FilePocket(folder).Resolve(first[0].Id) == source
                && File.ReadAllText(source) == "original content"
                && !System.Text.Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(folder, "pocket.bin"))).Contains(source);
        });
        check("Pocket deduplicates files and retains their identifiers", () =>
        {
            var id = shelf.Read()[0].Id;
            return shelf.Add(new[] { source, source.ToUpperInvariant() }).Single().Id == id;
        });
        check("Pocket rejects invalid batches atomically", () =>
        {
            try { shelf.Add(new[] { source, Path.Combine(folder, "missing.txt") }); return false; }
            catch (ArgumentException) { return shelf.Read().Count == 1; }
        });
        check("Pocket rejects remote paths and oversized batches", () =>
        {
            foreach (var paths in new[] { new[] { @"\\server\share\file.txt" }, Enumerable.Repeat(source, 17).ToArray(), new[] { "relative.txt" } })
            { try { shelf.Add(paths); return false; } catch (ArgumentException) { } }
            return shelf.Read().Count == 1;
        });
        check("Removing a pocket entry preserves its original file", () =>
        {
            shelf.Remove(shelf.Read()[0].Id);
            return new FilePocket(folder).Read().Count == 0 && File.ReadAllText(source) == "original content";
        });
        check("Pocket marks moved files unavailable and refuses to open stale references", () =>
        {
            var item = shelf.Add(new[] { source })[0];File.Move(source, source + ".moved");
            if (shelf.Read()[0].Available) return false;
            try { shelf.Resolve(item.Id); return false; } catch (FileNotFoundException) { return true; }
        });
        check("Companion choices persist and invalid preferences fall back to Yuta", () =>
        {
            var store = new Store(folder);
            foreach(var id in new[] { "yuta", "panda", "rika", "invalid" })
            {
                var settings = store.Data["settings"]!.DeepClone();settings["companion"] = id;store.Update("settings",settings);
                if(new Store(folder).Data["settings"]!["companion"]!.GetValue<string>() != (id == "invalid" ? "yuta" : id)) return false;
            }
            return true;
        });
    }
}
