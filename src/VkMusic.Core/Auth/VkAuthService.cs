using System.Net;
using System.Text;
using System.Text.Json;
using VkMusic.Core.Models;
using VkMusic.Core.Vk;

namespace VkMusic.Core.Auth;

/// <summary>
/// Прямая авторизация через login.vk.com (KateMobile). Экспериментальный путь:
/// VK может требовать капчу или блокировать сторонние client_id.
/// </summary>
public sealed class VkAuthService : IVkAuthService
{
    private readonly HttpClient _http;
    private readonly VkOptions _options;
    private readonly TimeProvider _clock;
    private readonly Dictionary<string, Challenge> _challenges = new(StringComparer.Ordinal);
    private readonly object _sync = new();

    public VkAuthService(HttpClient http, VkOptions? options = null, TimeProvider? clock = null)
    {
        _http = http;
        _options = options ?? new VkOptions();
        _clock = clock ?? TimeProvider.System;
    }

    public async Task<AuthResult> StartPasswordAsync(string login, string password, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(login) || string.IsNullOrWhiteSpace(password))
            return AuthResult.Fail("Введите номер телефона (или e-mail) и пароль.");

        var form = new Dictionary<string, string>
        {
            ["email"] = login.Trim(),
            ["pass"] = password,
            ["v"] = _options.ApiVersion,
            ["client_id"] = _options.KateClientId.ToString(),
            ["scope"] = _options.DefaultScope,
            ["redirect_uri"] = _options.OAuthRedirect,
            ["2fa_supported"] = "1",
            ["lang"] = _options.Language,
            ["uuid"] = Guid.NewGuid().ToString("N")
        };

        using var request = new HttpRequestMessage(HttpMethod.Post, "https://login.vk.com/?act=login")
        {
            Content = new FormUrlEncodedContent(form)
        };
        request.Headers.UserAgent.ParseAdd(_options.UserAgent);

        using var response = await _http.SendAsync(request, ct).ConfigureAwait(false);
        var body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
        var location = response.Headers.Location?.ToString();

        var token = ExtractToken(location) ?? ExtractToken(body);
        if (token is not null)
            return AuthResult.Ok(BuildPasswordSession(token, ExtractUserId(location ?? body) ?? 0));

        var cookies = ReadCookies(response);

        if (ContainsMarker(body, "auth.validatePhone"))
        {
            var challenge = CreateChallenge(AuthStatus.NeedSmsCode, cookies);
            return AuthResult.Need(AuthStatus.NeedSmsCode, "Введите код из SMS.", challenge.Id);
        }

        if (ContainsMarker(body, "2fa") || ContainsMarker(body, "twofa"))
        {
            var challenge = CreateChallenge(AuthStatus.NeedTwoFactor, cookies);
            return AuthResult.Need(AuthStatus.NeedTwoFactor, "Введите пароль двухфакторной аутентификации.", challenge.Id);
        }

        return AuthResult.Fail("ВКонтакте не принял вход. Проверьте номер и пароль, либо войдите через окно OAuth или вставьте токен.");
    }

    public async Task<AuthResult> SubmitCodeAsync(string code, string? twoFactorPassword = null, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(code))
            return AuthResult.Fail("Код не может быть пустым.");

        Challenge? challenge;
        lock (_sync)
        {
            challenge = _challenges.Values
                .Where(c => _clock.GetUtcNow() - c.CreatedAt <= _options.PendingAuthTtl)
                .OrderByDescending(c => c.CreatedAt)
                .FirstOrDefault();
        }

        if (challenge is null)
            return AuthResult.Fail("Сессия входа истекла. Начните вход заново.");

        var form = new Dictionary<string, string>
        {
            ["code"] = code.Trim(),
            ["client_id"] = _options.KateClientId.ToString(),
            ["v"] = _options.ApiVersion,
            ["lang"] = _options.Language
        };
        if (!string.IsNullOrWhiteSpace(twoFactorPassword))
            form["password"] = twoFactorPassword;

        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            "https://api.vk.com/method/auth.validatePhone");
        request.Content = new FormUrlEncodedContent(form);
        request.Headers.UserAgent.ParseAdd(_options.UserAgent);
        if (challenge.Cookies.Count > 0)
            request.Headers.TryAddWithoutValidation("Cookie", string.Join("; ", challenge.Cookies.Select(c => c.Key + "=" + c.Value)));

        using var response = await _http.SendAsync(request, ct).ConfigureAwait(false);
        var body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);

        var token = ExtractToken(response.Headers.Location?.ToString()) ?? ExtractToken(body) ?? ExtractJsonToken(body);
        if (token is not null)
        {
            var userId = ExtractUserId((response.Headers.Location?.ToString() ?? "") + body) ?? ExtractJsonUserId(body) ?? 0;
            RemoveChallenge(challenge.Id);
            return AuthResult.Ok(BuildPasswordSession(token, userId));
        }

        if (ContainsMarker(body, "2fa") || ContainsMarker(body, "twofa"))
            return AuthResult.Need(AuthStatus.NeedTwoFactor, "Введите пароль двухфакторной аутентификации.", challenge.Id);

        return AuthResult.Fail("Код не подошёл или ВКонтакте отклонил вход. Попробуйте ещё раз.");
    }

    public async Task<AuthSession> ImportTokenAsync(string token, CancellationToken ct = default)
    {
        var normalized = NormalizeAccessToken(token);
        if (string.IsNullOrWhiteSpace(normalized))
            throw new ArgumentException("Токен пуст", nameof(token));
        return await ValidateTokenAsync(normalized, AuthProvider.ManualToken, ct).ConfigureAwait(false);
    }

    /// <summary>
    /// Принимает и «сырой» токен, и URL после OAuth-redirect
    /// (https://oauth.vk.com/blank.html#access_token=...&expires_in=...),
    /// и строку вида access_token=..., и Bearer-заголовок.
    /// </summary>
    public static string NormalizeAccessToken(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return string.Empty;

        var text = token.Trim().Trim('"', '\'').Trim();
        if (text.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
            text = text["Bearer ".Length..].Trim();

        var marker = text.IndexOf("access_token=", StringComparison.OrdinalIgnoreCase);
        if (marker >= 0)
        {
            text = text[(marker + "access_token=".Length)..];
            var stop = text.IndexOfAny(new[] { '&', '#', '"', '\'', ' ', '\r', '\n', '\t' });
            if (stop >= 0) text = text[..stop];

            try
            {
                text = Uri.UnescapeDataString(text);
            }
            catch (UriFormatException)
            {
                // оставляем как есть — VK вернёт понятную ошибку
            }
        }

        return text.Trim().Trim('"', '\'').Trim();
    }

    public async Task<AuthSession> ValidateTokenAsync(string token, AuthProvider provider, CancellationToken ct = default)
    {
        var client = new VkApiClient(_http, token, _options);
        var user = await client.GetUserAsync(ct: ct).ConfigureAwait(false);

        return new AuthSession
        {
            AccessToken = token,
            UserId = user.Id,
            Provider = provider,
            UserAgent = _options.UserAgent,
            CreatedAt = _clock.GetUtcNow(),
            ExpiresAt = null,
            AudioAvailable = true,
            User = user
        };
    }

    public AuthSession CreateDemoSession() => new()
    {
        AccessToken = "demo",
        UserId = 0,
        Provider = AuthProvider.Demo,
        UserAgent = _options.UserAgent,
        CreatedAt = _clock.GetUtcNow(),
        AudioAvailable = true,
        Warning = "Демо-режим: играет встроенная библиотека, VK не подключён.",
        User = new AuthUser { Id = 0, FirstName = "Демо", LastName = "Слушатель" }
    };

    private AuthSession BuildPasswordSession(string token, long userId) => new()
    {
        AccessToken = token,
        UserId = userId,
        Provider = AuthProvider.Password,
        UserAgent = _options.UserAgent,
        CreatedAt = _clock.GetUtcNow(),
        AudioAvailable = true,
        User = new AuthUser { Id = userId }
    };

    private Challenge CreateChallenge(AuthStatus status, Dictionary<string, string> cookies)
    {
        var challenge = new Challenge(Guid.NewGuid().ToString("N"), status, _clock.GetUtcNow(), cookies);
        lock (_sync) _challenges[challenge.Id] = challenge;
        return challenge;
    }

    private void RemoveChallenge(string id)
    {
        lock (_sync) _challenges.Remove(id);
    }

    private static bool ContainsMarker(string body, string marker) =>
        body.Contains(marker, StringComparison.OrdinalIgnoreCase);

    private static string? ExtractToken(string? text)
    {
        if (string.IsNullOrEmpty(text)) return null;
        var index = text.IndexOf("access_token=", StringComparison.Ordinal);
        if (index < 0) return null;

        var start = index + "access_token=".Length;
        var end = text.IndexOfAny(['&', '#', '"', '\''], start);
        var raw = end < 0 ? text[start..] : text[start..end];
        return string.IsNullOrWhiteSpace(raw) ? null : Uri.UnescapeDataString(raw);
    }

    private static long? ExtractUserId(string? text)
    {
        if (string.IsNullOrEmpty(text)) return null;
        var index = text.IndexOf("user_id=", StringComparison.Ordinal);
        if (index < 0) return null;

        var start = index + "user_id=".Length;
        var end = text.IndexOfAny(['&', '#', '"', '\''], start);
        var raw = end < 0 ? text[start..] : text[start..end];
        return long.TryParse(raw, out var id) ? id : null;
    }

    private static string? ExtractJsonToken(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("response", out var response)) return null;
            if (response.ValueKind != JsonValueKind.Object) return null;
            return response.TryGetProperty("token", out var token) && token.ValueKind == JsonValueKind.String
                ? token.GetString()
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static long? ExtractJsonUserId(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("response", out var response)) return null;
            return response.ValueKind == JsonValueKind.Object
                   && response.TryGetProperty("user_id", out var id)
                   && id.TryGetInt64(out var parsed)
                ? parsed
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static Dictionary<string, string> ReadCookies(HttpResponseMessage response)
    {
        var cookies = new Dictionary<string, string>(StringComparer.Ordinal);
        if (!response.Headers.TryGetValues("Set-Cookie", out var values)) return cookies;

        foreach (var header in values)
        {
            var pair = header.Split(';', 2)[0];
            var eq = pair.IndexOf('=');
            if (eq <= 0) continue;
            var name = pair[..eq].Trim();
            var value = pair[(eq + 1)..].Trim();
            if (name.Length > 0) cookies[name] = value;
        }

        return cookies;
    }

    private sealed record Challenge(string Id, AuthStatus Status, DateTimeOffset CreatedAt, Dictionary<string, string> Cookies);
}
