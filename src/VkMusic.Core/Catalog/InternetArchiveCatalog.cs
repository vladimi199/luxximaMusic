using System.Globalization;
using System.Text;
using System.Text.Json;
using VkMusic.Core.Models;

namespace VkMusic.Core.Catalog;

public sealed record CatalogAlbum(
    string Id,
    string Title,
    string Creator,
    int? Year,
    string Cover,
    int Downloads);

public sealed record CatalogAlbumDetail(CatalogAlbum Album, IReadOnlyList<Track> Tracks);

public sealed record CatalogHome(IReadOnlyList<CatalogAlbum> Albums, IReadOnlyList<Track> Tracks);

/// <summary>
/// Бесплатный каталог Internet Archive netlabels: полные mp3, альбомы и обложки,
/// без API-ключа. Используется как собственный каталог приложения.
/// </summary>
public sealed class InternetArchiveCatalog
{
    private const string SearchEndpoint = "https://archive.org/advancedsearch.php";
    private const string MetadataEndpoint = "https://archive.org/metadata";
    private const string DownloadEndpoint = "https://archive.org/download";
    private const string Collection = "netlabels";

    private readonly HttpClient _http;
    private readonly Dictionary<string, CacheEntry> _cache = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _gate = new(1, 1);

    public InternetArchiveCatalog(HttpClient http) => _http = http;

    public async Task<CatalogHome> GetHomeAsync(int limit, CancellationToken ct)
    {
        var albums = await SearchAsync("", Math.Clamp(limit, 1, 12), ct);
        var details = await Task.WhenAll(albums.Select(a => GetAlbumAsync(a.Id, ct)));
        var tracks = details
            .SelectMany(d => d.Tracks)
            .OrderByDescending(t => t.Year ?? 0)
            .Take(24)
            .ToList();
        return new CatalogHome(albums, tracks);
    }

    public async Task<IReadOnlyList<CatalogAlbum>> SearchAsync(string query, int limit, CancellationToken ct)
    {
        var cacheKey = "search:" + query.Trim().ToLowerInvariant() + ":" + limit;
        if (TryCache(cacheKey, out IReadOnlyList<CatalogAlbum>? cached) && cached is not null) return cached;

        var filters = $"collection:{Collection} AND mediatype:audio";
        if (!string.IsNullOrWhiteSpace(query))
        {
            var safe = new string(query.Where(c => char.IsLetterOrDigit(c) || c is ' ' or '-' or '\'').ToArray()).Trim();
            if (safe.Length > 0) filters += $" AND (title:({safe}) OR creator:({safe}))";
        }

        var url = SearchEndpoint +
                  "?q=" + Uri.EscapeDataString(filters) +
                  "&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=downloads" +
                  "&sort[]=downloads+desc&rows=" + Math.Clamp(limit, 1, 30) + "&page=1&output=json";

        using var doc = await GetJsonAsync(url, ct);
        var albums = new List<CatalogAlbum>();
        if (!doc.RootElement.TryGetProperty("response", out var response) ||
            !response.TryGetProperty("docs", out var docs)) return albums;

        foreach (var item in docs.EnumerateArray())
        {
            var id = Str(item, "identifier");
            if (string.IsNullOrWhiteSpace(id)) continue;
            var title = Str(item, "title");
            var creator = Str(item, "creator");
            var year = Int(item, "year");
            var downloads = Int(item, "downloads") ?? 0;
            albums.Add(new CatalogAlbum(id, title.Length == 0 ? id : title,
                creator.Length == 0 ? "Internet Archive" : creator, year,
                CoverFor(id), downloads));
        }

        Store(cacheKey, albums);
        return albums;
    }

    public async Task<CatalogAlbumDetail> GetAlbumAsync(string id, CancellationToken ct)
    {
        var cacheKey = "album:" + id;
        if (TryCache(cacheKey, out CatalogAlbumDetail? cached) && cached is not null) return cached;

        using var doc = await GetJsonAsync($"{MetadataEndpoint}/{Uri.EscapeDataString(id)}", ct);
        var root = doc.RootElement;
        var meta = root.TryGetProperty("metadata", out var m) ? m : default;
        var title = meta.ValueKind == JsonValueKind.Object ? Str(meta, "title") : id;
        var creator = meta.ValueKind == JsonValueKind.Object ? Str(meta, "creator") : "";
        var year = meta.ValueKind == JsonValueKind.Object ? Int(meta, "year") : null;
        if (year is null && meta.ValueKind == JsonValueKind.Object && DateTime.TryParse(Str(meta, "date"), out var date))
            year = date.Year;

        var files = root.TryGetProperty("files", out var fs) ? fs : default;
        var tracks = new List<Track>();
        var pngs = new List<string>();
        if (files.ValueKind == JsonValueKind.Array)
        {
            foreach (var file in files.EnumerateArray())
            {
                var name = Str(file, "name");
                if (name.EndsWith(".png", StringComparison.OrdinalIgnoreCase) && !name.Contains("spectrogram", StringComparison.OrdinalIgnoreCase))
                    pngs.Add(name);
            }

            foreach (var file in files.EnumerateArray())
            {
                var name = Str(file, "name");
                if (!name.EndsWith(".mp3", StringComparison.OrdinalIgnoreCase)) continue;
                if (name.Contains("spectrogram", StringComparison.OrdinalIgnoreCase)) continue;
                var length = Dbl(file, "length");
                if (length is null or <= 0) continue;

                var trackTitle = Str(file, "title");
                if (trackTitle.Length == 0) trackTitle = Path.GetFileNameWithoutExtension(name);
                var artist = Str(file, "artist");
                if (artist.Length == 0) artist = Str(file, "creator");
                if (artist.Length == 0) artist = creator.Length == 0 ? "Internet Archive" : creator;

                var baseName = Path.GetFileNameWithoutExtension(name);
                var art = pngs.FirstOrDefault(p => Path.GetFileNameWithoutExtension(p) == baseName)
                          ?? pngs.FirstOrDefault();
                var photo = art is null ? CoverFor(id) : $"{DownloadEndpoint}/{Uri.EscapeDataString(id)}/{Uri.EscapeDataString(art)}";

                tracks.Add(new Track
                {
                    Key = TrackKey(id, name),
                    Title = trackTitle,
                    Artist = artist,
                    Album = string.IsNullOrWhiteSpace(Str(file, "album")) ? title : Str(file, "album"),
                    DurationSec = (int)Math.Round(length.Value),
                    Genre = NullIfEmpty(Str(file, "genre")),
                    Year = year,
                    Url = $"{DownloadEndpoint}/{Uri.EscapeDataString(id)}/{Uri.EscapeDataString(name)}",
                    Photo = photo,
                    IsDemo = false,
                    Available = true
                });
            }
        }

        var album = new CatalogAlbum(id, string.IsNullOrWhiteSpace(title) ? id : title,
            string.IsNullOrWhiteSpace(creator) ? "Internet Archive" : creator, year,
            tracks.FirstOrDefault()?.Photo ?? CoverFor(id), 0);
        var detail = new CatalogAlbumDetail(album, tracks);
        Store(cacheKey, detail);
        return detail;
    }

    public static bool TryParseTrackKey(string key, out string itemId, out string fileName)
    {
        itemId = "";
        fileName = "";
        var parts = key.Split('.');
        if (parts.Length != 3 || parts[0] != "ia") return false;
        itemId = parts[1];
        try
        {
            var raw = parts[2].Replace('-', '+').Replace('_', '/');
            raw = raw.PadRight(raw.Length + (4 - raw.Length % 4) % 4, '=');
            fileName = Encoding.UTF8.GetString(Convert.FromBase64String(raw));
            return fileName.Length > 0;
        }
        catch (FormatException)
        {
            return false;
        }
    }

    public static string TrackKey(string itemId, string fileName)
    {
        var encoded = Convert.ToBase64String(Encoding.UTF8.GetBytes(fileName))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return $"ia.{itemId}.{encoded}";
    }

    public static string CoverFor(string itemId) => $"https://archive.org/services/img/{Uri.EscapeDataString(itemId)}";

    private async Task<JsonDocument> GetJsonAsync(string url, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.TryAddWithoutValidation("User-Agent", "VKMusicDesktop/1.0 (local catalog)");
        using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseContentRead, ct);
        response.EnsureSuccessStatusCode();
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        return await JsonDocument.ParseAsync(stream, cancellationToken: ct);
    }

    private bool TryCache<T>(string key, out T? value)
    {
        lock (_cache)
        {
            if (_cache.TryGetValue(key, out var entry) && entry.Expires > DateTimeOffset.UtcNow)
            {
                value = (T?)entry.Value;
                return true;
            }
        }
        value = default;
        return false;
    }

    private void Store(string key, object value)
    {
        lock (_cache)
        {
            if (_cache.Count > 80)
                foreach (var old in _cache.Where(kv => kv.Value.Expires <= DateTimeOffset.UtcNow).Take(20).ToList())
                    _cache.Remove(old.Key);
            _cache[key] = new CacheEntry(value, DateTimeOffset.UtcNow.AddMinutes(10));
        }
    }

    private static string Str(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value)
            ? value.ValueKind == JsonValueKind.Array
                ? string.Join(", ", value.EnumerateArray().Select(v => v.ToString()))
                : value.ToString()
            : "";

    private static int? Int(JsonElement element, string name) =>
        int.TryParse(Str(element, name), NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) ? value : null;

    private static double? Dbl(JsonElement element, string name) =>
        double.TryParse(Str(element, name), NumberStyles.Float, CultureInfo.InvariantCulture, out var value) ? value : null;

    private static string? NullIfEmpty(string value) => string.IsNullOrWhiteSpace(value) ? null : value;

    private sealed record CacheEntry(object Value, DateTimeOffset Expires);
}
