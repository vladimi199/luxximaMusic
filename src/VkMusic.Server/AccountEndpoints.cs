using VkMusic.Core.Accounts;
using VkMusic.Core.Catalog;
using VkMusic.Core.Models;

namespace VkMusic.Server;

/// <summary>Локальные аккаунты, лайки, плейлисты и бесплатный каталог Internet Archive.</summary>
public static class AccountEndpoints
{
    public const string UserCookie = "vkm_user";

    public static void MapAccountApi(this WebApplication app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/app/me", (HttpContext ctx, AppState s) =>
        {
            var user = CurrentUser(ctx);
            return Results.Ok(new
            {
                authenticated = user is not null,
                user,
                vk = s.Info,
                vkLinked = user is not null && s.Accounts.GetLinkedVkUserId(user.Id) is not null
            });
        });

        api.MapGet("/app/profile", (HttpContext ctx, AppState s) =>
        {
            var user = RequireUser(ctx);
            if (user is null) return Unauthorized();

            var likes = s.Accounts.GetLikes(user.Id);
            var playlists = s.Accounts.GetPlaylists(user.Id);
            var events = s.History.Events;
            var playsCount = events.Count(e => e.Type == PlaybackEventType.Play);
            var completedCount = events.Count(e => e.Type == PlaybackEventType.Complete);
            var skipsCount = events.Count(e => e.Type == PlaybackEventType.Skip);

            return Results.Ok(new
            {
                user,
                isDemo = string.Equals(user.Email, "demo@vk.local", StringComparison.OrdinalIgnoreCase),
                vkLinked = s.Accounts.GetLinkedVkUserId(user.Id) is not null,
                vk = s.Info,
                stats = new
                {
                    likesCount = likes.Count,
                    playlistsCount = playlists.Count,
                    cachedCount = s.Cache.Count,
                    cachedBytes = s.Cache.SizeBytes,
                    playsCount,
                    completedCount,
                    skipsCount
                }
            });
        });

        api.MapPost("/app/register", (RegisterRequest body, HttpContext ctx, AppState s) =>
        {
            try
            {
                var user = s.Accounts.Register(body.Email ?? "", body.Password ?? "", body.DisplayName);
                var session = s.Accounts.CreateSession(user);
                SetUserCookie(ctx, session.Token);
                return Results.Ok(new { authenticated = true, user, vk = s.Info });
            }
            catch (AccountException ex)
            {
                return Bad(ex.Message);
            }
        });

        api.MapPost("/app/login", (LoginRequest body, HttpContext ctx, AppState s) =>
        {
            var user = s.Accounts.Login(body.Email ?? "", body.Password ?? "");
            if (user is null) return Bad("Неверный e-mail или пароль.");
            var session = s.Accounts.CreateSession(user);
            SetUserCookie(ctx, session.Token);
            return Results.Ok(new { authenticated = true, user, vk = s.Info });
        });

        api.MapPost("/app/demo", (HttpContext ctx, AppState s) =>
        {
            var user = s.Accounts.EnsureDemoUser();
            var session = s.Accounts.CreateSession(user);
            SetUserCookie(ctx, session.Token);
            if (!s.SignedIn) s.SetSession(s.Auth.CreateDemoSession());
            if (s.Session is not null) s.Accounts.LinkVk(user.Id, s.Session.UserId, s.Session.User.FullName);
            return Results.Ok(new { authenticated = true, user, vk = s.Info });
        });

        api.MapPost("/app/logout", (HttpContext ctx, AppState s) =>
        {
            s.Accounts.RevokeSession(ctx.Request.Cookies[UserCookie]);
            ctx.Response.Cookies.Delete(UserCookie);
            s.Logout();
            return Results.Ok(new { authenticated = false });
        });

        api.MapGet("/app/likes", (HttpContext ctx, AppState s) =>
        {
            var user = RequireUser(ctx);
            return user is null ? Unauthorized() : Results.Ok(new { keys = s.Accounts.GetLikes(user.Id) });
        });

        api.MapPost("/app/likes/{key}", (string key, HttpContext ctx, AppState s) =>
        {
            var user = RequireUser(ctx);
            if (user is null) return Unauthorized();
            try
            {
                var liked = s.Accounts.ToggleLike(user.Id, key);
                return Results.Ok(new { liked, key });
            }
            catch (AccountException ex)
            {
                return Bad(ex.Message);
            }
        });

        api.MapGet("/app/playlists", (HttpContext ctx, AppState s) =>
        {
            var user = RequireUser(ctx);
            if (user is null) return Unauthorized();
            return Results.Ok(new
            {
                playlists = s.Accounts.GetPlaylists(user.Id).Select(p => new
                {
                    id = p.Id,
                    key = $"local_{p.Id}",
                    title = p.Title,
                    count = p.TrackKeys.Count,
                    tracks = p.TrackKeys
                })
            });
        });

        api.MapPost("/app/playlists", (PlaylistRequest body, HttpContext ctx, AppState s) =>
        {
            var user = RequireUser(ctx);
            if (user is null) return Unauthorized();
            try
            {
                var playlist = s.Accounts.CreatePlaylist(user.Id, body.Title ?? "");
                return Results.Ok(new { id = playlist.Id, key = $"local_{playlist.Id}", title = playlist.Title, count = 0 });
            }
            catch (AccountException ex)
            {
                return Bad(ex.Message);
            }
        });

        api.MapPost("/app/playlists/{id:long}/tracks", (long id, AddTrackRequest body, HttpContext ctx, AppState s) =>
        {
            var user = RequireUser(ctx);
            if (user is null) return Unauthorized();
            if (string.IsNullOrWhiteSpace(body.Key)) return Bad("Не указан трек.");
            s.Accounts.AddTrackToPlaylist(user.Id, id, body.Key);
            return Results.Ok(new { ok = true, id, key = body.Key });
        });

        api.MapGet("/catalog/home", async (HttpContext ctx, AppState s, int? limit, CancellationToken ct) =>
        {
            var user = CurrentUser(ctx);
            try
            {
                var home = await s.Ia.GetHomeAsync(limit ?? 8, ct);
                var likes = user is null ? [] : s.Accounts.GetLikes(user.Id).ToList();
                return Results.Ok(new
                {
                    albums = home.Albums,
                    tracks = home.Tracks,
                    likes,
                    source = "internet-archive-netlabels"
                });
            }
            catch (HttpRequestException ex)
            {
                return Bad("Каталог Internet Archive сейчас недоступен: " + ex.Message);
            }
        });

        api.MapGet("/catalog/search", async (HttpContext ctx, AppState s, string? q, int? limit, CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(q) || q.Trim().Length < 2) return Results.Ok(new { albums = Array.Empty<object>(), query = q });
            try
            {
                var albums = await s.Ia.SearchAsync(q.Trim(), Math.Clamp(limit ?? 12, 1, 30), ct);
                return Results.Ok(new { albums, query = q });
            }
            catch (HttpRequestException ex)
            {
                return Bad("Каталог Internet Archive сейчас недоступен: " + ex.Message);
            }
        });

        api.MapGet("/catalog/albums/{id}", async (string id, AppState s, CancellationToken ct) =>
        {
            try
            {
                var detail = await s.Ia.GetAlbumAsync(id, ct);
                return Results.Ok(detail);
            }
            catch (HttpRequestException ex)
            {
                return Bad("Альбом не загрузился: " + ex.Message);
            }
        });
    }

    private static AppUser? CurrentUser(HttpContext ctx) => ctx.Items["app_user"] as AppUser;

    private static AppUser? RequireUser(HttpContext ctx) => CurrentUser(ctx);

    private static void SetUserCookie(HttpContext ctx, string token)
    {
        ctx.Response.Cookies.Append(UserCookie, token, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Path = "/",
            IsEssential = true,
            Expires = DateTimeOffset.UtcNow.AddDays(30)
        });
    }

    private static IResult Bad(string message) =>
        Results.Json(new { error = new { code = "bad_request", message } }, statusCode: StatusCodes.Status400BadRequest);

    private static IResult Unauthorized() =>
        Results.Json(new { error = new { code = "unauthorized", message = "Сначала войдите в аккаунт приложения." } }, statusCode: StatusCodes.Status401Unauthorized);

    public sealed record RegisterRequest(string? Email, string? Password, string? DisplayName);
    public sealed record LoginRequest(string? Email, string? Password);
    public sealed record PlaylistRequest(string? Title);
    public sealed record AddTrackRequest(string? Key);
}
