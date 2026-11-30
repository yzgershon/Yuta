using System.Drawing.Imaging;
using System.Text;
using Windows.Data.Pdf;
using Windows.Storage;
using Windows.Storage.Streams;

namespace Yuta.Services;

internal static class LocalConversion
{
    internal static async Task<object> DescribeAsync(string path)
    {
        var file = new FileInfo(path);
        if (!file.Exists || file.Length > 100_000_000) throw new ArgumentException("Choose a local image or PDF smaller than 100 MB.");
        var pdf = file.Extension.Equals(".pdf", StringComparison.OrdinalIgnoreCase);
        var pages = 0u;
        if (pdf) { var document = await PdfDocument.LoadFromFileAsync(await StorageFile.GetFileFromPathAsync(path)); pages = document.PageCount; }
        else { using var image = Image.FromFile(path); ValidatePixels(image.Width, image.Height); }
        return new { name = file.Name, extension = pdf ? "PDF" : file.Extension.TrimStart('.').ToUpperInvariant(), pages, formats = pdf ? new[] { "PNG", "JPG", "BMP" } : new[] { "PNG", "JPG", "BMP", "PDF" } };
    }
    internal static async Task ConvertAsync(string source, string destination, string format, int page)
    {
        if (!new[] { "PNG", "JPG", "BMP", "PDF" }.Contains(format)) throw new ArgumentException("Unsupported output format.");
        var input = new FileInfo(source);
        if (!input.Exists || input.Length > 100_000_000) throw new ArgumentException("Choose a local image or PDF smaller than 100 MB.");
        if (Path.GetFullPath(source).Equals(Path.GetFullPath(destination), StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("Choose a different name to preserve the original.");
        var temporary = destination + ".yuta-" + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using var bitmap = source.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) ? await RenderPageAsync(source, page) : LoadImage(source);
            if (format == "PDF") WritePdf(bitmap, temporary);
            else bitmap.Save(temporary, format == "PNG" ? ImageFormat.Png : format == "JPG" ? ImageFormat.Jpeg : ImageFormat.Bmp);
            File.Move(temporary, destination, true);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }
    private static void ValidatePixels(int width, int height)
    { if ((long)width * height > 40_000_000 || width < 1 || height < 1) throw new ArgumentException("Choose an image up to 40 megapixels."); }
    private static Bitmap LoadImage(string path)
    { using var image = Image.FromFile(path); ValidatePixels(image.Width, image.Height); return new Bitmap(image); }
    private static async Task<Bitmap> RenderPageAsync(string source, int pageNumber)
    {
        var document = await PdfDocument.LoadFromFileAsync(await StorageFile.GetFileFromPathAsync(source));
        if (pageNumber < 1 || pageNumber > document.PageCount) throw new ArgumentException("Choose an existing PDF page.");
        using var page = document.GetPage((uint)(pageNumber - 1));
        using var stream = new InMemoryRandomAccessStream();
        var scale = Math.Min(2.5, 2400 / Math.Max(page.Size.Width, page.Size.Height));
        await page.RenderToStreamAsync(stream, new PdfPageRenderOptions { DestinationWidth = Math.Max(1u, (uint)(page.Size.Width * scale)), DestinationHeight = Math.Max(1u, (uint)(page.Size.Height * scale)) });
        using var reader = new DataReader(stream.GetInputStreamAt(0)); await reader.LoadAsync((uint)stream.Size);
        var bytes = new byte[(int)stream.Size]; reader.ReadBytes(bytes);
        using var memory = new MemoryStream(bytes); using var image = Image.FromStream(memory); return new Bitmap(image);
    }
    // A single image page, embedded as JPEG. No scripting, fonts or external resources.
    private static void WritePdf(Bitmap source, string destination)
    {
        using var opaque = new Bitmap(source.Width, source.Height, PixelFormat.Format24bppRgb);
        using (var graphics = Graphics.FromImage(opaque)) { graphics.Clear(Color.White); graphics.DrawImage(source, 0, 0); }
        using var jpeg = new MemoryStream(); opaque.Save(jpeg, ImageFormat.Jpeg);
        using var output = File.Create(destination);
        void Text(string value) { var bytes = Encoding.ASCII.GetBytes(value); output.Write(bytes); }
        var offsets = new List<long> { 0 };
        void Begin(int number) { offsets.Add(output.Position); Text($"{number} 0 obj\n"); }
        Text("%PDF-1.4\n");
        Begin(1); Text("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        Begin(2); Text("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
        var scale = Math.Min(1d, 14400d / Math.Max(source.Width, source.Height));
        var width = Math.Max(1, (int)(source.Width * scale)); var height = Math.Max(1, (int)(source.Height * scale));
        Begin(3); Text($"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n");
        Begin(4); Text($"<< /Type /XObject /Subtype /Image /Width {source.Width} /Height {source.Height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {jpeg.Length} >>\nstream\n"); jpeg.Position = 0; jpeg.CopyTo(output); Text("\nendstream\nendobj\n");
        var commands = $"q {width} 0 0 {height} 0 0 cm /Im0 Do Q\n";
        Begin(5); Text($"<< /Length {Encoding.ASCII.GetByteCount(commands)} >>\nstream\n{commands}endstream\nendobj\n");
        var xref = output.Position; Text("xref\n0 6\n0000000000 65535 f \n");
        foreach (var offset in offsets.Skip(1)) Text(offset.ToString("D10", System.Globalization.CultureInfo.InvariantCulture) + " 00000 n \n");
        Text($"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");
    }
}
