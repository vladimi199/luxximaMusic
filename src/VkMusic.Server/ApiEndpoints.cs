using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using VkMusic.Core;
using VkMusic.Core.Accounts;
using VkMusic.Core.Catalog;
using VkMusic.Core.Demo;
using VkMusic.Core.Mix;
using VkMusic.Core.Models;
using VkMusic.Core.Vk;

namespace VkMusic.Server;

/// <summary>HTTP-контракт из SPEC.md (таблица «HTTP API»).</summary>
public static class ApiEndpoints
{
    private static readonly JsonSerializerOptions SettingsJson = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };

    public static void MapVkMusicApi(this WebApplication app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/health", () => Results.Ok(new
        {
            status = "ok",
            version = VkMusicInfo.Version,
            mode = "desktop"
        }));

        api.MapGet("/auth/status", (AppState s) => Results.Ok(s.Info));

        api.MapPost("/auth/demo", (HttpContext ctx, AppState s) =>
        {
            s.SetSession(s.Auth.CreateDemoSession());
            LinkVk(ctx, s);
            return Results.Ok(s.Info);
        });

        api.MapPost("/auth/password/start", async (PasswordStart body, AppState s, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(body.Login) || string.IsNullOrWhiteSpace(body.Password))
                return Bad("Введите телефон/почту и пароль.");
            try
            {
                var result = await s.Auth.StartPasswordAsync(body.Login.Trim(), body.Password, ct);
                if (result.Session is not null && result.Status == AuthStatus.Done) s.SetSession(result.Session);
                return Results.Ok(AuthStep(result));
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapPost("/auth/password/code", async (PasswordCode body, AppState s, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(body.Code)) return Bad("Введите код.");
            try
            {
                var result = await s.Auth.SubmitCodeAsync(body.Code.Trim(), body.Password, ct);
                if (result.Session is not null && result.Status == AuthStatus.Done) s.SetSession(result.Session);
                return Results.Ok(AuthStep(result));
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapPost("/auth/token", async (TokenRequest body, HttpContext ctx, AppState s, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(body.Token)) return Bad("Вставьте access_token.");
            try
            {
                var session = await s.Auth.ImportTokenAsync(body.Token.Trim(), ct);
                try
                {
                    await s.Client(session).GetAudioAsync(session.UserId, 0, 1, ct);
                }
                catch (VkApiException ex) when (ex.IsAudioDenied)
                {
                    session.AudioAvailable = false;
                    session.Warning = "Аккаунт не имеет доступа к аудио (VK вернул ошибку " + ex.ErrorCode + "). Попробуйте OAuth-вход.";
                }

                s.SetSession(session);
                LinkVk(ctx, s);
                return Results.Ok(s.Info);
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapPost("/auth/logout", (AppState s) =>
        {
            s.Logout();
            return Results.Ok(s.Info);
        });

        api.MapGet("/library", async (AppState s, int? offset, int? count, CancellationToken ct) =>
        {
            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");
            try
            {
                var page = await LoadLibraryAsync(s, session, Math.Max(0, offset ?? 0), Math.Clamp(count ?? 100, 1, 500), ct);
                return Results.Ok(new
                {
                    tracks = page.Tracks,
                    playlists = page.Playlists,
                    recommendations = page.Recommendations,
                    totalTracks = page.TotalTracks,
                    totalPlaylists = page.TotalPlaylists,
                    counts = new
                    {
                        tracks = page.TotalTracks,
                        playlists = page.TotalPlaylists,
                        cached = s.Cache.Count
                    }
                });
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapGet("/playlists/{id}", async (string id, AppState s, CancellationToken ct) =>
        {
            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");

            if (session.IsDemo)
            {
                var demo = s.DemoPlaylists.FirstOrDefault(p => p.Key == id || p.Id.ToString() == id);
                return demo is null ? NotFound("Плейлист не найден.") : Results.Ok(demo);
            }

            try
            {
                var (ownerId, playlistId, accessKey) = SplitPlaylistKey(id, session.UserId);
                var playlist = await s.Client(session).GetPlaylistAsync(ownerId, playlistId, accessKey, ct);
                foreach (var track in playlist.Tracks)
                    track.Cached = s.Cache.Contains(track.Key);
                return Results.Ok(playlist);
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapPost("/playlists/{id}/tracks", async (string id, AddTracksRequest body, AppState s, CancellationToken ct) =>
        {
            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");
            var keys = body.TrackIds?.Where(k => !string.IsNullOrWhiteSpace(k)).ToList() ?? [];

            if (session.IsDemo)
            {
                var playlist = s.DemoPlaylists.FirstOrDefault(p => p.Key == id || p.Id.ToString() == id);
                if (playlist is null) return NotFound("Плейлист не найден.");
                playlist.Tracks ??= [];
                foreach (var key in keys)
                {
                    var track = DemoCatalog.Find(key);
                    if (track is not null && playlist.Tracks.All(t => t.Key != track.Key))
                        playlist.Tracks.Add(track);
                }

                playlist.Count = playlist.Tracks.Count;
                return Results.Ok(playlist);
            }

            try
            {
                var (ownerId, playlistId) = SplitKey(id, session.UserId);
                var client = s.Client(session);
                foreach (var key in keys)
                {
                    var (trackOwner, trackId) = SplitKey(key, session.UserId);
                    await client.AddAudioAsync(trackId, trackOwner, ct);
                }

                return Results.Ok(await client.GetPlaylistAsync(ownerId, playlistId, null, ct));
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapDelete("/playlists/{id}/tracks/{trackId}", async (string id, string trackId, AppState s, CancellationToken ct) =>
        {
            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");

            if (session.IsDemo)
            {
                var playlist = s.DemoPlaylists.FirstOrDefault(p => p.Key == id || p.Id.ToString() == id);
                if (playlist is null) return NotFound("Плейлист не найден.");
                playlist.Tracks?.RemoveAll(t => t.Key == trackId || t.Id.ToString() == trackId);
                playlist.Count = playlist.Tracks?.Count ?? 0;
                return Results.Ok(playlist);
            }

            try
            {
                var (ownerId, audioId) = SplitKey(trackId, session.UserId);
                await s.Client(session).DeleteAudioAsync(audioId, ownerId, ct);
                var (playlistOwner, playlistId) = SplitKey(id, session.UserId);
                return Results.Ok(await s.Client(session).GetPlaylistAsync(playlistOwner, playlistId, null, ct));
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapGet("/search", async (string? q, AppState s, int? offset, int? count, CancellationToken ct) =>
        {
            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");
            var query = (q ?? "").Trim();
            var skip = Math.Max(0, offset ?? 0);
            var take = Math.Clamp(count ?? 50, 1, 200);

            if (session.IsDemo)
            {
                var all = DemoCatalog.Tracks
                    .Where(t => query.Length == 0 ||
                                t.Title.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                                t.Artist.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                                (t.Genre?.Contains(query, StringComparison.OrdinalIgnoreCase) ?? false))
                    .ToList();
                return Results.Ok(new { tracks = all.Skip(skip).Take(take), total = all.Count, query });
            }

            if (query.Length == 0) return Results.Ok(new { tracks = Array.Empty<Track>(), total = 0, query });

            try
            {
                var tracks = await s.Client(session).SearchAsync(query, skip, take, ct);
                return Results.Ok(new { tracks, total = tracks.Count, query });
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
        });

        api.MapGet("/mix/queue", async (HttpContext ctx, AppState s, int? count, double? novelty, int? seed, string? source, CancellationToken ct) =>
        {
            var session = s.Session;
            var mode = (source ?? "mixed").Trim().ToLowerInvariant();
            if (mode is not ("mixed" or "likes" or "vk")) mode = "mixed";

            List<Track> candidates;
            if (session is null)
            {
                try
                {
                    candidates = (await s.Ia.GetHomeAsync(8, ct)).Tracks.ToList();
                }
                catch (HttpRequestException ex)
                {
                    return Bad("Каталог Internet Archive сейчас недоступен: " + ex.Message);
                }
            }
            else
            {
                try
                {
                    candidates = await LoadCandidatesAsync(s, session, ct);
                }
                catch (VkApiException ex)
                {
                    return VkError(ex);
                }
            }

            var options = new MixOptions
            {
                Count = Math.Clamp(count ?? 40, 1, 100),
                Novelty = Math.Clamp(novelty ?? s.Settings.Current.Novelty, 0, 1),
                Seed = seed ?? Random.Shared.Next(1, int.MaxValue)
            };

            var stats = s.History.BuildStats();
            var liked = new HashSet<string>(StringComparer.Ordinal);
            if (mode != "vk")
            {
                liked.UnionWith(stats.Where(kv => kv.Value.Likes > 0).Select(kv => kv.Key));
                if (ctx.Items["app_user"] is AppUser user)
                    liked.UnionWith(s.Accounts.GetLikes(user.Id));
            }

            // Режим «По лайкам профиля»: фильтруем кандидатов по лайкнутым трекам и близким артистам/жанрам
            if (mode == "likes" && liked.Count > 0)
            {
                var likedTracks = candidates.Where(t => liked.Contains(t.Key)).ToList();
                var likedArtists = likedTracks
                    .Select(t => t.Artist.Trim().ToLowerInvariant())
                    .Where(a => a.Length > 0)
                    .ToHashSet(StringComparer.Ordinal);
                var likedGenres = likedTracks
                    .Select(t => (t.Genre ?? "").Trim().ToLowerInvariant())
                    .Where(g => g.Length > 0)
                    .ToHashSet(StringComparer.Ordinal);

                var focused = candidates
                    .Where(t =>
                        liked.Contains(t.Key) ||
                        likedArtists.Contains(t.Artist.Trim().ToLowerInvariant()) ||
                        (!string.IsNullOrEmpty(t.Genre) && likedGenres.Contains(t.Genre.Trim().ToLowerInvariant())))
                    .ToList();

                if (focused.Count > 0)
                    candidates = focused;
            }

            options = options with { LikedKeys = liked.ToList() };

            var queue = s.Mix.BuildQueue(candidates, s.History.Events, options);
            return Results.Ok(new
            {
                queue,
                seed = options.Seed,
                novelty = options.Novelty,
                candidates = candidates.Count,
                source = mode
            });
        });

        api.MapPost("/playback/event", (PlaybackRequest body, AppState s) =>
        {
            if (string.IsNullOrWhiteSpace(body.TrackId)) return Bad("Не указан трек.");
            if (!Enum.TryParse<PlaybackEventType>(body.Type, ignoreCase: true, out var type))
                return Bad("Неизвестный тип события.");

            s.History.Add(new PlaybackEvent
            {
                TrackKey = body.TrackId,
                Type = type,
                PositionSec = Math.Max(0, body.Position),
                AtUtc = DateTimeOffset.UtcNow
            });
            return Results.Ok(new { ok = true });
        });

        api.MapGet("/history", (AppState s) => Results.Ok(new { events = s.History.Recent(100) }));

        api.MapGet("/stream/{key}", async (string key, HttpContext ctx, AppState s, CancellationToken ct) =>
        {
            if (InternetArchiveCatalog.TryParseTrackKey(key, out var iaItem, out var iaFile))
            {
                await ProxyIaAsync(ctx, s, iaItem, iaFile, ct);
                return Results.Empty;
            }

            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");

            if (key.StartsWith("demo_", StringComparison.Ordinal))
            {
                var demo = DemoCatalog.Find(key);
                if (demo is null) return NotFound("Демо-трек не найден.");
                return Results.File(DemoCatalog.AudioFor(key), "audio/wav", enableRangeProcessing: true);
            }

            var cached = s.Cache.GetPath(key);
            if (cached is not null)
                return Results.File(cached, "audio/mpeg", enableRangeProcessing: true);

            try
            {
                var track = await s.Client(session).GetByIdAsync(key, ct);
                if (track is null || string.IsNullOrWhiteSpace(track.Url)) return NotFound("Трек недоступен.");
                var path = await EnsureCachedAsync(s, track, ct);
                return path is null
                    ? NotFound("Не удалось получить аудио.")
                    : Results.File(path, "audio/mpeg", enableRangeProcessing: true);
            }
            catch (VkApiException ex)
            {
                return VkError(ex);
            }
            catch (HttpRequestException)
            {
                return Bad("VK не отдал аудиофайл. Возможно, ссылка устарела — обновите библиотеку.");
            }
        });

        api.MapGet("/cache", (AppState s) => Results.Ok(new
        {
            items = s.Cache.List(),
            count = s.Cache.Count,
            sizeBytes = s.Cache.SizeBytes,
            limitBytes = s.Cache.LimitBytes
        }));

        api.MapPost("/cache/{key}", async (string key, AppState s, CancellationToken ct) =>
        {
            var session = s.Session;
            if (session is null) return Unauthorized("Сначала войдите в аккаунт.");

            if (s.Cache.Contains(key))
                return Results.Ok(new { cached = true, key, sizeBytes = s.Cache.List().First(c => c.Key == key).SizeBytes });

            if (key.StartsWith("demo_", StringComparison.Ordinal))
            {
                using var ms = new MemoryStream(DemoCatalog.AudioFor(key));
                await s.Cache.SaveAsync(key, ms, ct);
            }
            else
            {
                try
                {
                    var track = await s.Client(session).GetByIdAsync(key, ct);
                    if (track is null) return NotFound("Трек не найден.");
                    if (await EnsureCachedAsync(s, track, ct) is null) return Bad("Не удалось скачать трек.");
                }
                catch (VkApiException ex)
                {
                    return VkError(ex);
                }
            }

            return Results.Ok(new { cached = true, key, sizeBytes = s.Cache.List().First(c => c.Key == key).SizeBytes });
        });

        api.MapDelete("/cache/{key}", (string key, AppState s) =>
        {
            s.Cache.Remove(key);
            return Results.Ok(new { cached = false, key, sizeBytes = s.Cache.SizeBytes });
        });

        api.MapGet("/settings", (AppState s) => Results.Ok(s.Settings.Current));

        api.MapPut("/settings", (JsonElement patch, AppState s) =>
        {
            var merged = MergeSettings(s.Settings.Current, patch);
            s.ApplySettings(merged);
            return Results.Ok(s.Settings.Current);
        });

        api.MapGet("/layouts/{name}", (string name, AppState s) =>
        {
            var json = s.Layouts.Get(name);
            return json is null ? NotFound("Раскладка не найдена.") : Results.Content(json, "application/json");
        });

        api.MapPut("/layouts/{name}", async (string name, HttpRequest request, AppState s) =>
        {
            using var reader = new StreamReader(request.Body);
            var json = await reader.ReadToEndAsync();
            if (string.IsNullOrWhiteSpace(json)) return Bad("Пустая раскладка.");
            try
            {
                JsonDocument.Parse(json).Dispose();
            }
            catch (JsonException)
            {
                return Bad("Раскладка должна быть валидным JSON.");
            }

            s.Layouts.Save(name, json);
            return Results.Ok(new { saved = true, name });
        });

        api.MapGet("/fonts", () =>
        {
            var fonts = new[]
            {
                "Candara", "Segoe UI Variable Display", "Segoe UI", "Segoe UI Semibold", "Arial", "Georgia",
                "Tahoma", "Verdana", "Times New Roman", "Consolas", "Cascadia Code", "Cascadia Mono",
                "Calibri", "Cambria", "Trebuchet MS", "Comic Sans MS", "Impact", "Bahnschrift",
                "Bahnschrift Light", "Bahnschrift SemiBold"
            };
            return Results.Ok(new { fonts });
        });

        api.MapGet("/cover", async (string? artist, string? title, string? url, HttpContext ctx, AppState s, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(artist) && string.IsNullOrWhiteSpace(title) && string.IsNullOrWhiteSpace(url))
                return Bad("Укажите artist/title или url обложки.");

            var art = await s.Covers.GetCoverAsync(artist, title, url, ct);
            if (art is null) return NotFound("Обложка не найдена.");

            ctx.Response.Headers.CacheControl = "public, max-age=604800";
            return Results.File(art.Value.Bytes, art.Value.ContentType);
        });

        api.MapGet("/background", (AppState s) =>
        {
            var fileName = s.Settings.Current.BackgroundFileName;
            if (string.IsNullOrWhiteSpace(fileName)) return NotFound("Фон не установлен.");
            var safeName = Path.GetFileName(fileName);
            var fullPath = Path.Combine(s.Paths.Root, safeName);
            if (!File.Exists(fullPath)) return NotFound("Файл фона не найден.");
            var contentType = ResolveBackgroundContentType(Path.GetExtension(safeName));
            return Results.File(fullPath, contentType, enableRangeProcessing: true);
        });

        api.MapPost("/background", async (HttpRequest request, AppState s, CancellationToken ct) =>
        {
            if (!request.HasFormContentType)
                return Bad("Отправьте файл через multipart/form-data.");

            var form = await request.ReadFormAsync(ct);
            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Bad("Файл не выбран или пуст.");
            if (file.Length > 50 * 1024 * 1024)
                return Bad("Размер файла фона не должен превышать 50 МБ.");

            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            var kind = ext switch
            {
                ".gif" or ".png" or ".jpg" or ".jpeg" or ".webp" => "image",
                ".mp4" or ".webm" => "video",
                _ => null
            };
            if (kind is null)
                return Bad("Поддерживаются только GIF, PNG, JPG, WebP, MP4 и WebM.");

            CleanupBackgroundFiles(s.Paths.Root);

            var fileName = $"background-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}{ext}";
            var dest = Path.Combine(s.Paths.Root, fileName);
            await using (var target = File.Create(dest))
            {
                await file.CopyToAsync(target, ct);
            }

            var updated = s.Settings.Current.Clone();
            updated.BackgroundFileName = fileName;
            updated.BackgroundKind = kind;
            s.Settings.Save(updated);
            return Results.Ok(s.Settings.Current);
        });

        api.MapDelete("/background", (AppState s) =>
        {
            CleanupBackgroundFiles(s.Paths.Root);
            var updated = s.Settings.Current.Clone();
            updated.BackgroundFileName = null;
            updated.BackgroundKind = "none";
            s.Settings.Save(updated);
            return Results.Ok(s.Settings.Current);
        });
    }

    private static void CleanupBackgroundFiles(string root)
    {
        if (!Directory.Exists(root)) return;
        foreach (var existing in Directory.GetFiles(root, "background-*"))
        {
            try { File.Delete(existing); } catch { }
        }
    }

    private static string ResolveBackgroundContentType(string ext) => ext.ToLowerInvariant() switch
    {
        ".gif" => "image/gif",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".mp4" => "video/mp4",
        ".webm" => "video/webm",
        _ => "application/octet-stream"
    };

    private sealed record LibraryPage(List<Track> Tracks, List<Playlist> Playlists, List<Track> Recommendations, int TotalTracks, int TotalPlaylists);

    private static async Task<LibraryPage> LoadLibraryAsync(AppState s, AuthSession session, int offset, int count, CancellationToken ct)
    {
        if (session.IsDemo)
        {
            var all = DemoCatalog.Tracks;
            return new LibraryPage(
                all.Skip(offset).Take(count).ToList(),
                s.DemoPlaylists,
                all.OrderByDescending(t => t.Year ?? 0).Take(10).ToList(),
                all.Count,
                s.DemoPlaylists.Count);
        }

        var client = s.Client(session);
        var total = await client.GetAudioCountAsync(session.UserId, ct);
        var tracks = await client.GetAudioAsync(session.UserId, offset, count, ct);
        var playlists = await client.GetPlaylistsAsync(session.UserId, 0, 50, ct);
        List<Track> recommendations;
        try
        {
            recommendations = (await client.GetRecommendationsAsync(0, 10, ct)).ToList();
        }
        catch (VkApiException)
        {
            recommendations = [];
        }

        return new LibraryPage(tracks.ToList(), playlists.ToList(), recommendations, total, playlists.Count);
    }

    private static async Task<List<Track>> LoadCandidatesAsync(AppState s, AuthSession session, CancellationToken ct)
    {
        if (session.IsDemo) return DemoCatalog.Tracks.ToList();

        var client = s.Client(session);
        var library = (await client.GetAudioAsync(session.UserId, 0, 200, ct)).ToList();
        try
        {
            foreach (var rec in await client.GetRecommendationsAsync(0, 50, ct))
                if (library.All(t => t.Key != rec.Key)) library.Add(rec);
        }
        catch (VkApiException)
        {
        }

        return library;
    }

    private static async Task<string?> EnsureCachedAsync(AppState s, Track track, CancellationToken ct)
    {
        var existing = s.Cache.GetPath(track.Key);
        if (existing is not null) return existing;
        if (string.IsNullOrWhiteSpace(track.Url)) return null;

        using var request = new HttpRequestMessage(HttpMethod.Get, track.Url);
        request.Headers.TryAddWithoutValidation("User-Agent", s.Options.UserAgent);
        using var response = await s.Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        response.EnsureSuccessStatusCode();
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        return await s.Cache.SaveAsync(track.Key, stream, ct);
    }

    private static (long OwnerId, long PlaylistId, string? AccessKey) SplitPlaylistKey(string key, long fallbackOwner)
    {
        var parts = key.Split('_', 3);
        if (parts.Length >= 2 &&
            long.TryParse(parts[0], out var owner) &&
            long.TryParse(parts[1], out var playlistId))
        {
            var accessKey = parts.Length == 3 && !string.IsNullOrWhiteSpace(parts[2]) ? parts[2] : null;
            return (owner, playlistId, accessKey);
        }

        return (fallbackOwner, long.TryParse(key, out var single) ? single : 0, null);
    }

    private static (long OwnerId, long Id) SplitKey(string key, long fallbackOwner)
    {
        if (key.StartsWith("demo_", StringComparison.Ordinal)) return (DemoCatalog.DemoOwnerId, long.TryParse(key[5..], out var d) ? d : 0);
        var parts = key.Split('_');
        if (parts.Length == 2 && long.TryParse(parts[0], out var owner) && long.TryParse(parts[1], out var id))
            return (owner, id);
        return (fallbackOwner, long.TryParse(key, out var plain) ? plain : 0);
    }

    private static void LinkVk(HttpContext ctx, AppState s)
    {
        if (ctx.Items["app_user"] is not AppUser user || s.Session is null) return;
        s.Accounts.LinkVk(user.Id, s.Session.UserId, s.Session.User.FullName);
    }

    private static async Task ProxyIaAsync(HttpContext ctx, AppState s, string itemId, string fileName, CancellationToken ct)
    {
        var url = $"https://archive.org/download/{Uri.EscapeDataString(itemId)}/{Uri.EscapeDataString(fileName)}";
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        if (ctx.Request.Headers.TryGetValue("Range", out var range))
            request.Headers.TryAddWithoutValidation("Range", range.ToString());
        request.Headers.TryAddWithoutValidation("User-Agent", "VKMusicDesktop/1.0 (Internet Archive stream)");

        using var response = await s.Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if (!response.IsSuccessStatusCode)
        {
            ctx.Response.StatusCode = (int)response.StatusCode;
            await ctx.Response.WriteAsJsonAsync(new { error = new { code = "catalog_stream", message = "Internet Archive не отдал аудио." } });
            return;
        }

        ctx.Response.StatusCode = (int)response.StatusCode;
        foreach (var header in new[] { "Content-Type", "Content-Length", "Content-Range", "Accept-Ranges" })
        {
            if (response.Headers.TryGetValues(header, out var values) || response.Content.Headers.TryGetValues(header, out values))
                ctx.Response.Headers[header] = values.ToArray();
        }

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        await stream.CopyToAsync(ctx.Response.Body, ct);
    }

    private static object AuthStep(AuthResult result) => new
    {
        step = result.Status switch
        {
            AuthStatus.Done => "done",
            AuthStatus.NeedSmsCode => "sms",
            AuthStatus.NeedTwoFactor => "2fa",
            _ => "failed"
        },
        hint = result.Message,
        message = result.Message,
        challengeId = result.ChallengeId
    };

    private static AppSettings MergeSettings(AppSettings current, JsonElement patch)
    {
        var baseNode = JsonSerializer.SerializeToNode(current, SettingsJson)!.AsObject();
        foreach (var property in patch.EnumerateObject())
            baseNode[property.Name] = JsonNode.Parse(property.Value.GetRawText());

        var merged = baseNode.Deserialize<AppSettings>(SettingsJson) ?? current.Clone();
        return merged.Normalize();
    }

    private static IResult Bad(string message) =>
        Results.Json(new { error = new { code = "bad_request", message } }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult Unauthorized(string message) =>
        Results.Json(new { error = new { code = "unauthorized", message } }, statusCode: StatusCodes.Status401Unauthorized);

    private static IResult NotFound(string message) =>
        Results.Json(new { error = new { code = "not_found", message } }, statusCode: StatusCodes.Status404NotFound);

    private static IResult VkError(VkApiException ex)
    {
        var message = ex.ErrorCode switch
        {
            3 => "ВКонтакте не разрешает этому приложению доступ к аудио (ошибка 3). Токен VFeed не подойдёт — нужен токен Kate Mobile или VK Me.",
            5 => "ВКонтакте не принял токен (ошибка 5). Вставьте только значение access_token — без access_token=, кавычек и &expires_in; токен мог истечь или быть отозван.",
            6 => "ВКонтакте ограничил частоту запросов. Подождите несколько секунд.",
            9 => "Слишком много попыток входа. Подождите 30–60 минут и не повторяйте вход.",
            18 => "Аккаунт ВКонтакте заблокирован или удалён.",
            200 or 201 or 203 => "У аккаунта нет доступа к аудио ВКонтакте. Попробуйте OAuth-вход или другой аккаунт.",
            _ => "ВКонтакте вернул ошибку " + ex.ErrorCode + ". " + ex.Message
        };

        return Results.Json(
            new { error = new { code = "vk_error", message, vkCode = ex.ErrorCode, method = ex.Method } },
            statusCode: ex.IsRateLimit ? StatusCodes.Status429TooManyRequests : StatusCodes.Status502BadGateway);
    }

    private sealed record PasswordStart(string? Login, string? Password);
    private sealed record PasswordCode(string? Code, string? Password);
    private sealed record TokenRequest(string? Token);
    private sealed record AddTracksRequest(List<string>? TrackIds);
    private sealed record PlaybackRequest(string? TrackId, string? Type, double Position);
}
