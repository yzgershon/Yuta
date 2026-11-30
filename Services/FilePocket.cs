using System.Security.Cryptography;
using System.Text.Json;

namespace Yuta.Services;

public sealed record PocketFile(string Id, string Path, DateTimeOffset Added);
public sealed record PocketItem(string Id, string Name, string Extension, long Size, DateTimeOffset Added, bool Available);

// A pocket is a local reference shelf. Originals are never moved, uploaded or deleted.
public sealed class FilePocket
{
    public const int Limit = 40;
    private readonly string _path;
    private List<PocketFile> _files = new();
    public FilePocket(string root)
    {
        Directory.CreateDirectory(root);
        _path = System.IO.Path.Combine(root, "pocket.bin");
        if (!File.Exists(_path)) return;
        try
        {
            _files = (JsonSerializer.Deserialize<List<PocketFile>>(ProtectedData.Unprotect(File.ReadAllBytes(_path), null, DataProtectionScope.CurrentUser), Store.JsonOptions) ?? new()).Take(Limit).ToList();
        }
        catch (Exception error) when (error is CryptographicException or JsonException)
        {
            File.Copy(_path, _path + ".unreadable-" + DateTime.UtcNow.ToString("yyyyMMddHHmmssfff"), false);
        }
    }
    public IReadOnlyList<PocketItem> Read() => _files.Select(file =>
    {
        var info = new FileInfo(file.Path);
        return new PocketItem(file.Id, info.Name, info.Extension.TrimStart('.').ToUpperInvariant(), info.Exists ? info.Length : 0, file.Added, info.Exists);
    }).ToArray();
    public IReadOnlyList<PocketItem> Add(IEnumerable<string> paths)
    {
        var incoming = paths.Take(17).ToArray();
        if (incoming.Length is 0 or > 16) throw new ArgumentException("Choose between 1 and 16 files at a time.");
        // Validate the entire batch before changing the shelf.
        var normalized = incoming.Select(path =>
        {
            if (string.IsNullOrWhiteSpace(path) || !System.IO.Path.IsPathFullyQualified(path) || path.StartsWith(@"\\"))
                throw new ArgumentException("Choose a file on this computer.");
            var full = System.IO.Path.GetFullPath(path);
            if (!File.Exists(full)) throw new ArgumentException("This file is unavailable. Download it to your computer first.");
            return full;
        }).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        var next = _files.ToList();
        foreach (var path in normalized)
        {
            var old = next.Find(file => string.Equals(file.Path, path, StringComparison.OrdinalIgnoreCase));
            next.RemoveAll(file => string.Equals(file.Path, path, StringComparison.OrdinalIgnoreCase));
            next.Insert(0, new(old?.Id ?? Guid.NewGuid().ToString("N"), path, DateTimeOffset.UtcNow));
        }
        Commit(next.Take(Limit).ToList());
        return Read();
    }
    public IReadOnlyList<PocketItem> Remove(string id)
    {
        Commit(_files.Where(file => file.Id != id).ToList());
        return Read();
    }
    public string Resolve(string id)
    {
        var file = _files.Find(file => file.Id == id) ?? throw new ArgumentException("That file is no longer in your pocket.");
        if (!File.Exists(file.Path)) throw new FileNotFoundException("This file has moved or is unavailable. Add it again from its new location.");
        return file.Path;
    }
    private void Commit(List<PocketFile> next)
    {
        var encrypted = ProtectedData.Protect(JsonSerializer.SerializeToUtf8Bytes(next, Store.JsonOptions), null, DataProtectionScope.CurrentUser);
        File.WriteAllBytes(_path + ".tmp", encrypted);
        File.Move(_path + ".tmp", _path, true);
        _files = next;
    }
}
