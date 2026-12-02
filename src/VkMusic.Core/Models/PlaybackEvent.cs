namespace VkMusic.Core.Models;

public enum PlaybackEventType
{
    Play = 0,
    Pause = 1,
    Complete = 2,
    Skip = 3,
    Like = 4,
    Unlike = 5
}

public sealed class PlaybackEvent
{
    public string TrackKey { get; set; } = "";
    public PlaybackEventType Type { get; set; }
    public double PositionSec { get; set; }
    public DateTimeOffset AtUtc { get; set; } = DateTimeOffset.UtcNow;
}

public sealed record TrackStats(
    int Plays,
    int Completes,
    int Skips,
    int Likes,
    DateTimeOffset? LastPlayedAt,
    double AverageCompletion)
{
    public static readonly TrackStats Empty = new(0, 0, 0, 0, null, 0);
}
