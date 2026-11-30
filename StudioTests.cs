using System.Drawing.Imaging;
using System.Security.Cryptography;
using Yuta.Services;

namespace Yuta;
internal static class StudioTests
{
    internal static void Run(Action<string,Func<bool>> check,string root)
    {
        var folder=Path.Combine(root,"studio-fixtures");Directory.CreateDirectory(folder);
        var source=Path.Combine(folder,"original.png");
        using(var bitmap=new Bitmap(80,60)){using var graphics=Graphics.FromImage(bitmap);graphics.Clear(Color.CornflowerBlue);bitmap.Save(source,ImageFormat.Png);}
        var original=SHA256.HashData(File.ReadAllBytes(source));
        check("Local image conversion produces real outputs and preserves originals",()=>{
            foreach(var format in new[]{"PNG","JPG","BMP"}){var path=Path.Combine(folder,"converted."+format.ToLowerInvariant());LocalConversion.ConvertAsync(source,path,format,1).GetAwaiter().GetResult();using var image=Image.FromFile(path);if(image.Width!=80||image.Height!=60)return false;}
            return original.SequenceEqual(SHA256.HashData(File.ReadAllBytes(source)));
        });
        check("Image PDF is readable by Windows and renders back to an image",()=>{
            var pdf=Path.Combine(folder,"converted.pdf");LocalConversion.ConvertAsync(source,pdf,"PDF",1).GetAwaiter().GetResult();
            LocalConversion.DescribeAsync(pdf).GetAwaiter().GetResult();var png=Path.Combine(folder,"pdf-page.png");LocalConversion.ConvertAsync(pdf,png,"PNG",1).GetAwaiter().GetResult();using var image=Image.FromFile(png);return image.Width>0&&image.Height>0;
        });
        check("Conversion refuses original overwrite and invalid formats",()=>{
            foreach(var item in new[]{(source,"PNG"),(Path.Combine(folder,"bad.exe"),"EXE")}){try{LocalConversion.ConvertAsync(source,item.Item1,item.Item2,1).GetAwaiter().GetResult();return false;}catch(ArgumentException){}}
            return original.SequenceEqual(SHA256.HashData(File.ReadAllBytes(source)));
        });
        check("Invalid PDF page leaves no partial output",()=>{
            var output=Path.Combine(folder,"invalid.png");try{LocalConversion.ConvertAsync(Path.Combine(folder,"converted.pdf"),output,"PNG",999).GetAwaiter().GetResult();return false;}catch(ArgumentException){return !File.Exists(output)&&!Directory.EnumerateFiles(folder,"*.tmp").Any();}
        });
    }
}
