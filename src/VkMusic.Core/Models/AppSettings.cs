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
    public string Accent { get; set; } = "#8b5cf6";
    public string AccentSecondary { get; set; } = "#22d3ee";
    public double WindowOpacity { get; set; } = 0.75;
    public double PanelOpacity { get; set; } = 0.55;
    public BlurMode BlurMode { get; set; } = BlurMode.Acrylic;
    public double BlurStrength { get; set; } = 18;
    public string TintColor { get; set; } = "#0b0f1a";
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

    public AppSettings Normalize()
    {
        Theme = Theme is "light" or "dark" ? Theme : "dark";
        Accent = NormalizeColor(Accent, "#8b5cf6");
        AccentSecondary = NormalizeColor(AccentSecondary, "#22d3ee");
        TintColor = NormalizeColor(TintColor, "#0b0f1a");
        WindowOpacity = Math.Clamp(WindowOpacity, 0.35, 1);
        PanelOpacity = Math.Clamp(PanelOpacity, 0.15, 1);
        BlurStrength = Math.Clamp(BlurStrength, 0, 40);
        FontSize = Math.Clamp(FontSize, 11, 22);
        Novelty = Math.Clamp(Novelty, 0, 1);
        CrossfadeSec = Math.Clamp(CrossfadeSec, 0, 12);
        CacheLimitMb = Math.Clamp(CacheLimitMb, 128, 51200);
        Density = Density is "compact" or "normal" or "comfortable" ? Density : "normal";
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
