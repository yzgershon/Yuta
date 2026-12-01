using System.Security.Cryptography;
using System.Text.Json.Nodes;
namespace Notch.Native;
internal static class LegacyProfile
{
    internal static JsonArray Clipboard(string? directory=null)
    {
        var file=Path.Combine(directory??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Perch"),"clipboard.bin");
        if(!File.Exists(file))return new JsonArray();
        if(new FileInfo(file).Length>8_000_000)throw new InvalidOperationException("The old clipboard archive needs a manual import; it was left unchanged.");
        var json=ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser);
        if(JsonNode.Parse(json) is not JsonArray values)throw new InvalidOperationException("The old clipboard archive could not be read; it was left unchanged.");
        var result=new JsonArray();foreach(var item in values.Take(50))if(item is JsonObject row)result.Add(new JsonObject{["kind"]=row["type"]?.DeepClone(),["text"]=row["text"]?.DeepClone(),["image"]=row["image"]?.DeepClone(),["copied"]=row["copied"]?.DeepClone(),["pinned"]=row["pinned"]?.DeepClone()});
        return result;
    }
    internal static void Verify()
    {
        var dir=Path.Combine(Path.GetTempPath(),"yuta-migration-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(dir);
        try { var file=Path.Combine(dir,"clipboard.bin");var clear=System.Text.Encoding.UTF8.GetBytes("[{\"type\":\"text\",\"text\":\"fixture text\",\"pinned\":true,\"copied\":\"2026-12-01T00:00:00Z\"}]");var encrypted=ProtectedData.Protect(clear,null,DataProtectionScope.CurrentUser);File.WriteAllBytes(file,encrypted);var rows=Clipboard(dir);if(rows.Count!=1||rows[0]?["text"]?.GetValue<string>()!="fixture text"||!encrypted.SequenceEqual(File.ReadAllBytes(file)))throw new InvalidOperationException("Legacy import failed");
            var pocket=Path.Combine(dir,"pocket.bin");var pocketClear=System.Text.Encoding.UTF8.GetBytes("[{\"path\":\"C:\\\\fixture.txt\"}]");var pocketEncrypted=ProtectedData.Protect(pocketClear,null,DataProtectionScope.CurrentUser);File.WriteAllBytes(pocket,pocketEncrypted);if(Pocket(dir).Count!=1||!pocketEncrypted.SequenceEqual(File.ReadAllBytes(pocket)))throw new InvalidOperationException("Pocket import failed");Console.WriteLine("{\"ok\":true,\"clipboard\":true,\"pocket\":true,\"sourceUnchanged\":true,\"realProfileRead\":false}"); }
        finally {Directory.Delete(dir,true);}
    }
    internal static JsonArray Pocket(string? directory=null)
    {
        var file=Path.Combine(directory??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Perch"),"pocket.bin");
        if(!File.Exists(file))return new JsonArray();
        if(new FileInfo(file).Length>1_000_000)throw new InvalidOperationException("The old file pocket needs a manual import; it was left unchanged.");
        var json=ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser);
        if(JsonNode.Parse(json) is not JsonArray values)throw new InvalidOperationException("The old file pocket could not be read; it was left unchanged.");
        var result=new JsonArray();foreach(var row in values.Take(40)){var filePath=row?["path"]?.GetValue<string>();if(filePath is not null&&Path.IsPathFullyQualified(filePath)&&!filePath.StartsWith(@"\\"))result.Add(filePath);}return result;
    }
}
