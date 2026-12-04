using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Text;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;

// Loads the web app's typefaces (IBM Plex Sans and JetBrains Mono, SIL OFL) from embedded resources so the
// desktop app uses the same type as the site. GDI+ sees them through the private collection and GDI
// (TextRenderer, labels) through AddFontMemResourceEx. Any failure falls back to Segoe UI / Consolas.
internal static class SiteFonts
{
    private static readonly PrivateFontCollection Collection = new PrivateFontCollection();
    private static readonly List<IntPtr> Buffers = new List<IntPtr>();
    private static readonly FontFamily SansFamily, SansStrongFamily, MonoFamily;

    [DllImport("gdi32.dll")]
    private static extern IntPtr AddFontMemResourceEx(IntPtr font, uint length, IntPtr reserved, ref uint fonts);

    static SiteFonts()
    {
        foreach (string name in new[] { "SevenX.Font.Sans.ttf", "SevenX.Font.SansStrong.ttf", "SevenX.Font.Mono.ttf" })
        {
            try
            {
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
                {
                    if (stream == null) continue;
                    var bytes = new byte[stream.Length];
                    int read = 0;
                    while (read < bytes.Length)
                    {
                        int chunk = stream.Read(bytes, read, bytes.Length - read);
                        if (chunk <= 0) break;
                        read += chunk;
                    }
                    IntPtr memory = Marshal.AllocCoTaskMem(bytes.Length);
                    Marshal.Copy(bytes, 0, memory, bytes.Length);
                    Buffers.Add(memory);
                    Collection.AddMemoryFont(memory, bytes.Length);
                    uint count = 0;
                    AddFontMemResourceEx(memory, (uint)bytes.Length, IntPtr.Zero, ref count);
                }
            }
            catch (Exception error)
            {
                if (error is OutOfMemoryException) throw;
            }
        }
        FontFamily[] families = Collection.Families;
        SansFamily = families.FirstOrDefault(f => f.Name == "IBM Plex Sans");
        SansStrongFamily = families.FirstOrDefault(f => f.Name.StartsWith("IBM Plex Sans S", StringComparison.Ordinal));
        MonoFamily = families.FirstOrDefault(f => f.Name.StartsWith("JetBrains Mono", StringComparison.Ordinal));
    }

    private static Font Create(FontFamily family, string fallback, float size, FontStyle style)
    {
        if (family != null && family.IsStyleAvailable(style))
        {
            try { return new Font(family, size, style, GraphicsUnit.Point); }
            catch (ArgumentException) { }
        }
        return new Font(fallback, size, style, GraphicsUnit.Point);
    }

    internal static Font Sans(float size) { return Create(SansFamily, "Segoe UI", size, FontStyle.Regular); }
    internal static Font Strong(float size) { return Create(SansStrongFamily, "Segoe UI Semibold", size, FontStyle.Regular); }
    internal static Font Mono(float size) { return Create(MonoFamily, "Consolas", size, FontStyle.Regular); }
}
