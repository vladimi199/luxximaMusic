namespace VkMusic.Core.Models;

public enum BlurMode
{
    Off = 0,
    Blur = 1,
    Acrylic = 2,
    Mica = 3
}

public sealed class AppSettings
{
    public string Theme { get; set; } = "light";
    public string Accent { get; set; } = "#1b1bff";
    public string AccentSecondary { get; set; } = "#ff4d00";
    public double WindowOpacity { get; set; } = 1;
    public double PanelOpacity { get; set; } = 1;
    public BlurMode BlurMode { get; set; } = BlurMode.Off;
    public double BlurStrength { get; set; } = 0;
    public string TintColor { get; set; } = "#f4f1e9";
    public string FontFamily { get; set; } = "Candara";
    public double FontSize { get; set; } = 15;
    public string Density { get; set; } = "normal";
    public bool ReduceMotion { get; set; }
    public double Novelty { get; set; } = 0.5;
    public double CrossfadeSec { get; set; } = 0;
    public int CacheLimitMb { get; set; } = 2048;
    public bool StartMinimized { get; set; }
    public bool AlwaysOnTop { get; set; }
    public string Language { get; set; } = "ru";

    public AppSettings Normalize()
    {
        // One-time migration from the old glass defaults: the rebuilt interface
        // is a light, opaque print system, so a untouched profile moves with it.
        if (Accent == "#8b5cf6")
        {
            Accent = "#1b1bff";
            AccentSecondary = "#ff4d00";
            WindowOpacity = 1;
            PanelOpacity = 1;
            BlurMode = BlurMode.Off;
            BlurStrength = 0;
            TintColor = "#f4f1e9";
            if (FontFamily == "Segoe UI Variable Display") FontFamily = "Candara";
        }

        Theme = Theme is "light" or "dark" ? Theme : "light";
        Accent = NormalizeColor(Accent, "#1b1bff");
        AccentSecondary = NormalizeColor(AccentSecondary, "#ff4d00");
        TintColor = NormalizeColor(TintColor, "#f4f1e9");
        WindowOpacity = Math.Clamp(WindowOpacity, 0.35, 1);
        PanelOpacity = Math.Clamp(PanelOpacity, 0.15, 1);
        BlurStrength = Math.Clamp(BlurStrength, 0, 40);
        FontSize = Math.Clamp(FontSize, 11, 22);
        Novelty = Math.Clamp(Novelty, 0, 1);
        CrossfadeSec = Math.Clamp(CrossfadeSec, 0, 12);
        CacheLimitMb = Math.Clamp(CacheLimitMb, 128, 51200);
        Density = Density is "compact" or "normal" or "comfortable" ? Density : "normal";
        if (string.IsNullOrWhiteSpace(FontFamily)) FontFamily = "Candara";
        if (string.IsNullOrWhiteSpace(Language)) Language = "ru";
        return this;
    }

    public AppSettings Clone() => (AppSettings)MemberwiseClone();

    private static string NormalizeColor(string? value, string fallback)
    {
        if (string.IsNullOrWhiteSpace(value)) return fallback;
        var v = value.Trim();
        if (v.Length == 7 && v[0] == '#' && v.Skip(1).All(Uri.IsHexDigit)) return v.ToLowerInvariant();
        return fallback;
    }
}
