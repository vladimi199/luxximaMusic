using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using VkMusic.Core.Models;

namespace VkMusic.Core.Vk;

public sealed class VkApiClient
{
    private readonly HttpClient _http;
    private readonly VkOptions _options;
    private readonly TimeProvider _clock;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private DateTimeOffset _lastRequestAt = DateTimeOffset.MinValue;

    public VkApiClient(HttpClient http, string accessToken, VkOptions? options = null, TimeProvider? clock = null)
    {
        _http = http;
        AccessToken = accessToken;
        _options = options ?? new VkOptions();
        _clock = clock ?? TimeProvider.System;
    }

    public string AccessToken { get; }
    public VkOptions Options => _options;

    public async Task<AuthUser> GetUserAsync(long? userId = null, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("fields", "photo_200,domain,sex")
        };
        if (userId is not null) parameters.Add(new("user_ids", userId.Value.ToString()));

        using var doc = await CallAsync("users.get", parameters, ct: ct).ConfigureAwait(false);
        var response = doc.RootElement.GetProperty("response");
        if (response.ValueKind != JsonValueKind.Array || response.GetArrayLength() == 0)
            throw new VkApiException(-1, "Пустой ответ users.get", "users.get");

        var user = response[0];
        return new AuthUser
        {
            Id = GetLong(user, "id"),
            FirstName = GetString(user, "first_name") ?? "",
            LastName = GetString(user, "last_name") ?? "",
            Photo = GetString(user, "photo_200") ?? GetString(user, "photo_100"),
            ScreenName = GetString(user, "domain")
        };
    }

    public async Task<IReadOnlyList<Track>> GetAudioAsync(long ownerId, int offset = 0, int count = 100, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("owner_id", ownerId.ToString()),
            new("offset", Math.Max(0, offset).ToString()),
            new("count", Math.Clamp(count, 1, 200).ToString())
        };

        using var doc = await CallAsync("audio.get", parameters, ct: ct).ConfigureAwait(false);
        return MapAudioItems(doc.RootElement.GetProperty("response"));
    }

    public async Task<int> GetAudioCountAsync(long ownerId, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("owner_id", ownerId.ToString()),
            new("count", "1")
        };

        using var doc = await CallAsync("audio.get", parameters, ct: ct).ConfigureAwait(false);
        var response = doc.RootElement.GetProperty("response");
        return response.TryGetProperty("count", out var count) && count.TryGetInt32(out var value) ? value : 0;
    }

    public async Task<IReadOnlyList<Playlist>> GetPlaylistsAsync(long ownerId, int offset = 0, int count = 50, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("owner_id", ownerId.ToString()),
            new("offset", Math.Max(0, offset).ToString()),
            new("count", Math.Clamp(count, 1, 100).ToString())
        };

        using var doc = await CallAsync("audio.getPlaylists", parameters, ct: ct).ConfigureAwait(false);
        var response = doc.RootElement.GetProperty("response");
        if (!response.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            return [];

        return items.EnumerateArray().Select(MapPlaylist).ToList();
    }

    public async Task<Playlist> GetPlaylistAsync(long ownerId, long playlistId, string? accessKey = null, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("owner_id", ownerId.ToString()),
            new("playlist_id", playlistId.ToString())
        };
        if (!string.IsNullOrWhiteSpace(accessKey)) parameters.Add(new("access_key", accessKey));

        using var doc = await CallAsync("audio.getPlaylistById", parameters, ct: ct).ConfigureAwait(false);
        var response = doc.RootElement.GetProperty("response");
        var playlistEl = response.TryGetProperty("playlist", out var nested) && nested.ValueKind == JsonValueKind.Object
            ? nested
            : response;
        var mapped = MapPlaylist(playlistEl);

        if (mapped.Tracks.Count == 0)
        {
            var targetOwner = mapped.OwnerId != 0 ? mapped.OwnerId : ownerId;
            var targetId = mapped.Id != 0 ? mapped.Id : playlistId;
            var targetKey = !string.IsNullOrWhiteSpace(mapped.AccessKey) ? mapped.AccessKey : accessKey;

            // Для добавленных/подписных плейлистов треки могут храниться по original
            if (playlistEl.TryGetProperty("original", out var orig) && orig.ValueKind == JsonValueKind.Object)
            {
                var origOwner = GetLong(orig, "owner_id");
                var origId = GetLong(orig, "playlist_id");
                var origKey = GetString(orig, "access_key");
                if (origOwner != 0 && origId != 0)
                {
                    targetOwner = origOwner;
                    targetId = origId;
                    if (!string.IsNullOrWhiteSpace(origKey)) targetKey = origKey;
                }
            }

            var audioParams = new List<KeyValuePair<string, string?>>
            {
                new("owner_id", targetOwner.ToString()),
                new("album_id", targetId.ToString()),
                new("count", "200")
            };
            if (!string.IsNullOrWhiteSpace(targetKey)) audioParams.Add(new("access_key", targetKey));

            using var audioDoc = await CallAsync("audio.get", audioParams, ct: ct).ConfigureAwait(false);
            var tracks = MapAudioItems(audioDoc.RootElement.GetProperty("response"));
            mapped.Tracks.AddRange(tracks);
            if (mapped.Count == 0) mapped.Count = tracks.Count;
        }

        return mapped;
    }

    public async Task<IReadOnlyList<Track>> GetRecommendationsAsync(int offset = 0, int count = 50, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("offset", Math.Max(0, offset).ToString()),
            new("count", Math.Clamp(count, 1, 200).ToString())
        };

        using var doc = await CallAsync("audio.getRecommendations", parameters, ct: ct).ConfigureAwait(false);
        var response = doc.RootElement.GetProperty("response");
        return MapAudioItems(response);
    }

    public async Task<IReadOnlyList<Track>> SearchAsync(string query, int offset = 0, int count = 50, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("q", query),
            new("offset", Math.Max(0, offset).ToString()),
            new("count", Math.Clamp(count, 1, 200).ToString()),
            new("auto_complete", "1"),
            new("lyrics", "0"),
            new("performer_only", "0"),
            new("sort", "2")
        };

        using var doc = await CallAsync("audio.search", parameters, ct: ct).ConfigureAwait(false);
        var response = doc.RootElement.GetProperty("response");
        return MapAudioItems(response);
    }

    public async Task<IReadOnlyList<Track>> GetByIdsAsync(IReadOnlyList<string> keys, CancellationToken ct = default)
    {
        if (keys.Count == 0) return [];
        try
        {
            using var doc = await CallAsync("audio.getById", [new("audios", string.Join(',', keys))], ct: ct).ConfigureAwait(false);
            var response = doc.RootElement.GetProperty("response");
            return response.ValueKind == JsonValueKind.Array
                ? response.EnumerateArray().Select(MapTrack).ToList()
                : [];
        }
        catch (VkApiException ex) when (ex.ErrorCode == 100)
        {
            return [];
        }
    }

    public async Task<Track?> GetByIdAsync(string key, CancellationToken ct = default)
    {
        var tracks = await GetByIdsAsync([key], ct).ConfigureAwait(false);
        return tracks.FirstOrDefault();
    }

    public async Task AddAudioAsync(long audioId, long ownerId, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("audio_id", audioId.ToString()),
            new("owner_id", ownerId.ToString())
        };
        using var _ = await CallAsync("audio.add", parameters, post: true, ct: ct).ConfigureAwait(false);
    }

    public async Task DeleteAudioAsync(long audioId, long ownerId, CancellationToken ct = default)
    {
        var parameters = new List<KeyValuePair<string, string?>>
        {
            new("audio_id", audioId.ToString()),
            new("owner_id", ownerId.ToString())
        };
        using var _ = await CallAsync("audio.delete", parameters, post: true, ct: ct).ConfigureAwait(false);
    }

    private async Task<JsonDocument> CallAsync(
        string method,
        IEnumerable<KeyValuePair<string, string?>> parameters,
        bool post = false,
        CancellationToken ct = default)
    {
        var all = parameters
            .Where(p => p.Value is not null)
            .Select(p => new KeyValuePair<string, string?>(p.Key, p.Value))
            .ToList();
        all.Add(new("access_token", AccessToken));
        all.Add(new("v", _options.ApiVersion));
        all.Add(new("lang", _options.Language));

        for (var attempt = 0; ; attempt++)
        {
            HttpResponseMessage response;
            await _gate.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                await ThrottleAsync(ct).ConfigureAwait(false);
                var uri = BuildUri(method, all, post);
                using var request = new HttpRequestMessage(post ? HttpMethod.Post : HttpMethod.Get, uri);
                request.Headers.UserAgent.ParseAdd(_options.UserAgent);
                request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                if (post)
                    request.Content = new FormUrlEncodedContent(all.Select(p => new KeyValuePair<string, string>(p.Key, p.Value ?? "")));

                response = await _http.SendAsync(request, HttpCompletionOption.ResponseContentRead, ct).ConfigureAwait(false);
                _lastRequestAt = _clock.GetUtcNow();
            }
            finally
            {
                _gate.Release();
            }

            var body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            response.Dispose();

            JsonDocument doc;
            try
            {
                doc = JsonDocument.Parse(body);
            }
            catch (JsonException)
            {
                throw new VkApiException(-1, "VK API вернул некорректный ответ", method, body.Length > 500 ? body[..500] : body);
            }

            if (!doc.RootElement.TryGetProperty("error", out var error) || error.ValueKind != JsonValueKind.Object)
                return doc;

            var code = error.TryGetProperty("error_code", out var codeElement) && codeElement.TryGetInt32(out var parsed) ? parsed : -1;
            var message = GetString(error, "error_msg") ?? "VK API error";
            doc.Dispose();

            if (code == 6 && attempt < Math.Max(0, _options.MaxRetries))
            {
                var delay = _options.RetryBaseDelayMs * (int)Math.Pow(2, attempt);
                if (delay > 0) await Task.Delay(delay, ct).ConfigureAwait(false);
                continue;
            }

            throw new VkApiException(code, message, method);
        }
    }

    private async Task ThrottleAsync(CancellationToken ct)
    {
        var rate = _options.RateLimitPerSecond;
        if (rate <= 0 || _lastRequestAt == DateTimeOffset.MinValue) return;

        var interval = TimeSpan.FromSeconds(1.0 / rate);
        var elapsed = _clock.GetUtcNow() - _lastRequestAt;
        if (elapsed < interval)
        {
            var delay = interval - elapsed;
            await Task.Delay(delay, ct).ConfigureAwait(false);
        }
    }

    private Uri BuildUri(string method, IReadOnlyList<KeyValuePair<string, string?>> parameters, bool post)
    {
        var baseUri = _options.ApiBaseUrl.EndsWith('/') ? _options.ApiBaseUrl : _options.ApiBaseUrl + "/";
        if (post) return new Uri(baseUri + method);

        var query = string.Join('&', parameters.Select(p =>
            Uri.EscapeDataString(p.Key) + "=" + Uri.EscapeDataString(p.Value ?? "")));
        return new Uri(baseUri + method + "?" + query);
    }

    private static IReadOnlyList<Track> MapAudioItems(JsonElement response)
    {
        JsonElement items;
        if (response.ValueKind == JsonValueKind.Array)
        {
            items = response;
        }
        else if (response.ValueKind == JsonValueKind.Object && response.TryGetProperty("items", out var found))
        {
            items = found;
        }
        else
        {
            return [];
        }

        return items.EnumerateArray().Select(MapTrack).ToList();
    }

    private static Track MapTrack(JsonElement item)
    {
        var ownerId = GetLong(item, "owner_id");
        var id = GetLong(item, "id");
        var url = GetString(item, "url");

        return new Track
        {
            Key = ownerId + "_" + id,
            Id = id,
            OwnerId = ownerId,
            Title = GetString(item, "title") ?? "",
            Artist = GetString(item, "artist") ?? "",
            Album = GetString(item, "album"),
            DurationSec = (int)GetLong(item, "duration"),
            Genre = MapGenre(GetInt(item, "genre_id")),
            Year = GetInt(item, "year"),
            Url = url,
            Photo = GetString(item, "photo_300") ?? GetString(item, "photo_200") ?? GetString(item, "photo_100"),
            Available = !string.IsNullOrWhiteSpace(url),
            IsDemo = false
        };
    }

    private static Playlist MapPlaylist(JsonElement item)
    {
        var tracks = new List<Track>();
        if (item.TryGetProperty("tracks", out var trackArray) && trackArray.ValueKind == JsonValueKind.Array)
            tracks.AddRange(trackArray.EnumerateArray().Select(MapTrack));

        string? photo = null;
        if (item.TryGetProperty("photo", out var photoElement) && photoElement.ValueKind == JsonValueKind.Object)
            photo = GetString(photoElement, "photo_300") ?? GetString(photoElement, "photo_200") ?? GetString(photoElement, "photo_100");

        var ownerId = GetLong(item, "owner_id");
        var id = GetLong(item, "id");
        var accessKey = GetString(item, "access_key");

        return new Playlist
        {
            Key = ownerId + "_" + id + (string.IsNullOrEmpty(accessKey) ? "" : "_" + accessKey),
            OwnerId = ownerId,
            Id = id,
            Title = GetString(item, "title") ?? "",
            Description = GetString(item, "description"),
            Photo = photo,
            Count = (int)GetLong(item, "count"),
            AccessKey = accessKey,
            Tracks = tracks
        };
    }

    private static string? MapGenre(int? genreId) => genreId switch
    {
        1 => "Rock",
        2 => "Pop",
        3 => "Hip-Hop",
        4 => "Alternative",
        5 => "Electronic",
        6 => "Jazz",
        7 => "Reggae",
        8 => "Religious",
        9 => "Metal",
        10 => "Country",
        11 => "Soundtrack",
        12 => "Drum & Bass",
        13 => "Trance",
        14 => "Dubstep",
        15 => "Indie",
        16 => "Other",
        _ => null
    };

    private static string? GetString(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static long GetLong(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.TryGetInt64(out var parsed) ? parsed : 0;

    private static int? GetInt(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.TryGetInt32(out var parsed) ? parsed : null;
}
