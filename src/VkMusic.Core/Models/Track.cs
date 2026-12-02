namespace VkMusic.Core.Models;

/// <summary>Трек из VK или демо-каталога.</summary>
public sealed class Track
{
    public string Key { get; set; } = "";
    public long Id { get; set; }
    public long OwnerId { get; set; }
    public string Title { get; set; } = "";
    public string Artist { get; set; } = "";
    public string? Album { get; set; }
    public int DurationSec { get; set; }
    public string? Genre { get; set; }
    public int? Year { get; set; }
    public string? Url { get; set; }
    public string? Photo { get; set; }
    public bool IsDemo { get; set; }
    public double? Energy { get; set; }
    public double? Bpm { get; set; }
    public bool Available { get; set; } = true;
    public bool Cached { get; set; }

    public string Display => string.IsNullOrWhiteSpace(Artist) ? Title : $"{Artist} — {Title}";
}
