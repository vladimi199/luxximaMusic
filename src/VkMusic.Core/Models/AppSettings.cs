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
    public string Theme { get; set; } = "dark";
    public string Accent { get; set; } = "#ffffff";
    public string AccentSecondary { get; set; } = "#a1a1aa";
    public double WindowOpacity { get; set; } = 0.72;
    public double PanelOpacity { get; set; } = 0.52;
    public BlurMode BlurMode { get; set; } = BlurMode.Acrylic;
    public double BlurStrength { get; set; } = 28;
    public double GlassSaturation { get; set; } = 1.2;
    public bool Texture { get; set; } = true;
    public string TintColor { get; set; } = "#0a0a0c";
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
        // Миграция старых пресетов (зелёное стекло / мороз / бумага / нуар) на две базовые темы: dark и light.
        var wasLegacyGreen = Theme == "glass" || string.Equals(Accent, "#9be56a", StringComparison.OrdinalIgnoreCase);
        Theme = Theme switch
        {
            "glass" or "noir" => "dark",
            "frost" or "paper" => "light",
            "dark" or "light" or "system" => Theme,
            _ => "dark"
        };

        if (wasLegacyGreen)
        {
            Accent = Theme == "light" ? "#111114" : "#ffffff";
            AccentSecondary = Theme == "light" ? "#71717a" : "#a1a1aa";
            TintColor = Theme == "light" ? "#f5f5f7" : "#0a0a0c";
            BlurMode = BlurMode.Acrylic;
        }

        Theme = Theme is "dark" or "light" or "system" ? Theme : "dark";
        Accent = NormalizeColor(Accent, Theme == "light" ? "#111114" : "#ffffff");
        AccentSecondary = NormalizeColor(AccentSecondary, Theme == "light" ? "#71717a" : "#a1a1aa");
        TintColor = NormalizeColor(TintColor, Theme == "light" ? "#f5f5f7" : "#0a0a0c");
        WindowOpacity = Math.Clamp(WindowOpacity, 0.20, 1);
        PanelOpacity = Math.Clamp(PanelOpacity, 0.20, 1);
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
