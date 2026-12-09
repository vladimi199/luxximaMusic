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
    public string Theme { get; set; } = "glass";
    public string Accent { get; set; } = "#9be56a";
    public string AccentSecondary { get; set; } = "#4ade80";
    public double WindowOpacity { get; set; } = 0.72;
    public double PanelOpacity { get; set; } = 0.52;
    public BlurMode BlurMode { get; set; } = BlurMode.Acrylic;
    public double BlurStrength { get; set; } = 28;
    public double GlassSaturation { get; set; } = 1.45;
    public bool Texture { get; set; } = true;
    public string TintColor { get; set; } = "#0b0f16";
    public string FontFamily { get; set; } = "Segoe UI Variable Display";
    public double FontSize { get; set; } = 15;
    public string Density { get; set; } = "normal";
    public bool ReduceMotion { get; set; }
    public double Novelty { get; set; } = 0.5;
    public double CrossfadeSec { get; set; } = 0;
    public int CacheLimitMb { get; set; } = 2048;
    public bool StartMinimized { get; set; }
    public bool AlwaysOnTop { get; set; }
    public string Language { get; set; } = "ru";
    public string? BackgroundFileName { get; set; }
    public string BackgroundKind { get; set; } = "none";
    public double BackgroundOpacity { get; set; } = 0.65;
    public double BackgroundBlur { get; set; } = 6;

    public AppSettings Normalize()
    {
        // One-time migration: the print edition gave way to the liquid-glass
        // theme family. An untouched paper profile moves to the glass preset;
        // the paper preset stays selectable in Settings.
        var wasDark = Theme == "dark";
        Theme = Theme switch
        {
            "dark" => "glass",
            "light" => "paper",
            _ => Theme
        };
        if (wasDark)
        {
            Accent = "#9be56a";
            AccentSecondary = "#4ade80";
            PanelOpacity = 0.52;
            BlurMode = BlurMode.Acrylic;
            BlurStrength = 28;
            GlassSaturation = 1.45;
            Texture = true;
            TintColor = "#0b0f16";
            FontFamily = "Segoe UI Variable Display";
        }
        if (Theme == "paper" && Accent == "#1b1bff" && FontFamily == "Candara" && PanelOpacity >= 0.99 && BlurStrength <= 1)
        {
            Theme = "glass";
            Accent = "#9be56a";
            AccentSecondary = "#4ade80";
            PanelOpacity = 0.52;
            BlurMode = BlurMode.Acrylic;
            BlurStrength = 28;
            TintColor = "#0b0f16";
            FontFamily = "Segoe UI Variable Display";
        }

        // Profiles saved by the old acrylic build (purple accent, opaque panels,
        // zero blur) receive the liquid-glass defaults once. Their theme and
        // font choices are kept; the sliders stay free afterwards.
        if (Accent == "#8b5cf6" || Accent == "#6d9cff" || (PanelOpacity >= 0.99 && BlurStrength <= 1 && Theme == "glass"))
        {
            Accent = "#9be56a";
            AccentSecondary = "#4ade80";
            PanelOpacity = 0.52;
            BlurMode = BlurMode.Acrylic;
            BlurStrength = 28;
            GlassSaturation = 1.45;
            Texture = true;
            TintColor = "#0b0f16";
        }

        Theme = Theme is "paper" or "glass" or "frost" or "noir" ? Theme : "glass";
        Accent = NormalizeColor(Accent, "#1b1bff");
        AccentSecondary = NormalizeColor(AccentSecondary, "#ff4d00");
        TintColor = NormalizeColor(TintColor, "#f4f1e9");
        WindowOpacity = Math.Clamp(WindowOpacity, 0.20, 1);
        PanelOpacity = Math.Clamp(PanelOpacity, 0.12, 1);
        BlurStrength = Math.Clamp(BlurStrength, 0, 60);
        GlassSaturation = Math.Clamp(GlassSaturation, 1, 2);
        FontSize = Math.Clamp(FontSize, 11, 22);
        Novelty = Math.Clamp(Novelty, 0, 1);
        CrossfadeSec = Math.Clamp(CrossfadeSec, 0, 12);
        CacheLimitMb = Math.Clamp(CacheLimitMb, 128, 51200);
        Density = Density is "compact" or "normal" or "comfortable" ? Density : "normal";
        BackgroundKind = BackgroundKind is "image" or "video" ? BackgroundKind : "none";
        if (string.IsNullOrWhiteSpace(BackgroundFileName))
        {
            BackgroundFileName = null;
            BackgroundKind = "none";
        }
        BackgroundOpacity = Math.Clamp(BackgroundOpacity, 0, 1);
        BackgroundBlur = Math.Clamp(BackgroundBlur, 0, 40);
        if (string.IsNullOrWhiteSpace(FontFamily)) FontFamily = "Segoe UI Variable Display";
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
