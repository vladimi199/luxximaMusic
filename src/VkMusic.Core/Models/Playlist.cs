namespace VkMusic.Core.Models;

public sealed class Playlist
{
    public string Key { get; set; } = "";
    public long Id { get; set; }
    public long OwnerId { get; set; }
    public string Title { get; set; } = "";
    public string? Description { get; set; }
    public string? Photo { get; set; }
    public int Count { get; set; }
    public string? AccessKey { get; set; }
    public List<Track>? Tracks { get; set; }
}

public sealed class LibrarySnapshot
{
    public List<Track> Tracks { get; set; } = [];
    public List<Playlist> Playlists { get; set; } = [];
    public List<Track> Recommendations { get; set; } = [];
    public int TotalTracks { get; set; }
    public int TotalPlaylists { get; set; }
}
