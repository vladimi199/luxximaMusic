using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace VkMusic.Core.Catalog;

public readonly record struct CoverArtResult(byte[] Bytes, string ContentType);

/// <summary>
/// Поиск и локальное кэширование реальных обложек треков (iTunes Search API → Deezer API)
/// + same-origin прокси для прямых URL обложек VK, чтобы фронтенд мог читать пиксели без CORS.
/// </summary>
public sealed class CoverArtService
{
    private readonly HttpClient _http;
    private readonly string _cacheDir;
    private readonly ConcurrentDictionary<string, DateTimeOffset> _misses = new();
    private readonly ConcurrentDictionary<string, Lazy<Task<CoverArtResult?>>> _inflight = new();
    private readonly SemaphoreSlim _netGate = new(6, 6);

    public CoverArtService(HttpClient http, string cacheDirectory)
    {
        _http = http;
        _cacheDir = Path.Combine(Path.GetFullPath(cacheDirectory), "covers");
        Directory.CreateDirectory(_cacheDir);
    }

    public async Task<CoverArtResult?> GetCoverAsync(
        string? artist,
        string? title,
        string? directUrl,
        CancellationToken ct = default)
    {
        var cleanUrl = string.IsNullOrWhiteSpace(directUrl) ? null : directUrl.Trim();
        var cleanArtist = (artist ?? "").Trim();
        var cleanTitle = (title ?? "").Trim();

        if (cleanUrl is null && string.IsNullOrEmpty(cleanArtist) && string.IsNullOrEmpty(cleanTitle))
            return null;

        var keySource = cleanUrl is not null
            ? "url:" + cleanUrl
            : $"meta:{cleanArtist.ToLowerInvariant()}|{cleanTitle.ToLowerInvariant()}";
        var hash = HashKey(keySource);

        var cached = TryReadDiskCache(hash);
        if (cached is not null) return cached;

        if (_misses.TryGetValue(hash, out var missedAt) && DateTimeOffset.UtcNow - missedAt < TimeSpan.FromHours(6))
            return null;

        var lazy = _inflight.GetOrAdd(hash, _ => new Lazy<Task<CoverArtResult?>>(
            () => FetchAndCacheAsync(hash, cleanArtist, cleanTitle, cleanUrl, ct)));

        try
        {
            return await lazy.Value;
        }
        finally
        {
            _inflight.TryRemove(hash, out _);
        }
    }

    private async Task<CoverArtResult?> FetchAndCacheAsync(
        string hash,
        string artist,
        string title,
        string? directUrl,
        CancellationToken ct)
    {
        await _netGate.WaitAsync(ct);
        try
        {
            var cached = TryReadDiskCache(hash);
            if (cached is not null) return cached;

            string? artworkUrl = null;
            if (!string.IsNullOrWhiteSpace(directUrl) &&
                Uri.TryCreate(directUrl, UriKind.Absolute, out var parsed) &&
                (parsed.Scheme == Uri.UriSchemeHttp || parsed.Scheme == Uri.UriSchemeHttps))
            {
                artworkUrl = parsed.ToString();
            }

            if (artworkUrl is null)
                artworkUrl = await LookupItunesAsync(artist, title, ct);

            if (artworkUrl is null)
                artworkUrl = await LookupDeezerAsync(artist, title, ct);

            if (artworkUrl is null)
            {
                _misses[hash] = DateTimeOffset.UtcNow;
                return null;
            }

            var downloaded = await DownloadImageAsync(artworkUrl, ct);
            if (downloaded is null)
            {
                _misses[hash] = DateTimeOffset.UtcNow;
                return null;
            }

            WriteDiskCache(hash, downloaded.Value);
            return downloaded;
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch
        {
            _misses[hash] = DateTimeOffset.UtcNow;
            return null;
        }
        finally
        {
            _netGate.Release();
        }
    }

    private async Task<string?> LookupItunesAsync(string artist, string title, CancellationToken ct)
    {
        var query = $"{artist} {title}".Trim();
        if (string.IsNullOrEmpty(query)) return null;

        try
        {
            var url = $"https://itunes.apple.com/search?term={Uri.EscapeDataString(query)}&media=music&entity=song&limit=1";
            using var resp = await _http.GetAsync(url, ct);
            if (!resp.IsSuccessStatusCode) return null;

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("results", out var results) || results.GetArrayLength() == 0)
                return null;

            var first = results[0];
            if (first.TryGetProperty("artworkUrl100", out var artProp))
            {
                var art = artProp.GetString();
                if (!string.IsNullOrWhiteSpace(art))
                    return art.Replace("100x100bb", "300x300bb", StringComparison.OrdinalIgnoreCase);
            }
        }
        catch
        {
            // fall through to Deezer
        }

        return null;
    }

    private async Task<string?> LookupDeezerAsync(string artist, string title, CancellationToken ct)
    {
        var query = $"{artist} {title}".Trim();
        if (string.IsNullOrEmpty(query)) return null;

        try
        {
            var url = $"https://api.deezer.com/search?q={Uri.EscapeDataString(query)}&limit=1";
            using var resp = await _http.GetAsync(url, ct);
            if (!resp.IsSuccessStatusCode) return null;

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("data", out var data) || data.GetArrayLength() == 0)
                return null;

            var first = data[0];
            if (first.TryGetProperty("album", out var album))
            {
                if (album.TryGetProperty("cover_medium", out var med) && !string.IsNullOrWhiteSpace(med.GetString()))
                    return med.GetString();
                if (album.TryGetProperty("cover_big", out var big) && !string.IsNullOrWhiteSpace(big.GetString()))
                    return big.GetString();
            }
        }
        catch
        {
            // ignore
        }

        return null;
    }

    private async Task<CoverArtResult?> DownloadImageAsync(string url, CancellationToken ct)
    {
        using var resp = await _http.GetAsync(url, ct);
        if (!resp.IsSuccessStatusCode) return null;

        var bytes = await resp.Content.ReadAsByteArrayAsync(ct);
        if (bytes.Length == 0 || bytes.Length > 5 * 1024 * 1024) return null;

        var contentType = resp.Content.Headers.ContentType?.MediaType;
        if (string.IsNullOrWhiteSpace(contentType) || !contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            contentType = GuessContentType(bytes);

        return new CoverArtResult(bytes, contentType);
    }

    private CoverArtResult? TryReadDiskCache(string hash)
    {
        try
        {
            foreach (var (ext, mime) in new[] { (".jpg", "image/jpeg"), (".png", "image/png"), (".webp", "image/webp") })
            {
                var path = Path.Combine(_cacheDir, hash + ext);
                if (File.Exists(path))
                    return new CoverArtResult(File.ReadAllBytes(path), mime);
            }
        }
        catch
        {
            // ignore cache read issues
        }

        return null;
    }

    private void WriteDiskCache(string hash, CoverArtResult art)
    {
        try
        {
            var ext = art.ContentType switch
            {
                "image/png" => ".png",
                "image/webp" => ".webp",
                _ => ".jpg"
            };
            var path = Path.Combine(_cacheDir, hash + ext);
            File.WriteAllBytes(path, art.Bytes);
        }
        catch
        {
            // ignore disk write issues
        }
    }

    private static string GuessContentType(byte[] bytes)
    {
        if (bytes.Length >= 4 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47)
            return "image/png";
        if (bytes.Length >= 12 && bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[8] == 0x57 && bytes[9] == 0x45)
            return "image/webp";
        return "image/jpeg";
    }

    private static string HashKey(string value)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(value));
        return Convert.ToHexString(bytes.AsSpan(0, 16)).ToLowerInvariant();
    }
}
