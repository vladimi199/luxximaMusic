namespace VkMusic.Core.Vk;

public sealed class VkOptions
{
    public const string DefaultUserAgent =
        "KateMobileAndroid/56.1 lite-451 (Android 11; SDK 30; arm64-v8a; samsung SM-G991B; ru)";

    public string ApiBaseUrl { get; set; } = "https://api.vk.com/method/";
    public string ApiVersion { get; set; } = "5.199";
    public int RateLimitPerSecond { get; set; } = 3;
    public int MaxRetries { get; set; } = 3;
    public int RetryBaseDelayMs { get; set; } = 350;
    public string UserAgent { get; set; } = DefaultUserAgent;
    public long KateClientId { get; set; } = 2685278;
    public string OAuthRedirect { get; set; } = "https://oauth.vk.com/blank.html";
    public string DefaultScope { get; set; } = "audio,offline";
    public string Language { get; set; } = "ru";
    public TimeSpan PendingAuthTtl { get; set; } = TimeSpan.FromMinutes(10);

    public string BuildOAuthUrl(long? clientId = null)
    {
        var id = clientId ?? KateClientId;
        return "https://oauth.vk.com/authorize" +
               "?client_id=" + id +
               "&scope=" + Uri.EscapeDataString(DefaultScope) +
               "&redirect_uri=" + Uri.EscapeDataString(OAuthRedirect) +
               "&display=page&response_type=token&revoke=1&v=" + Uri.EscapeDataString(ApiVersion);
    }
}
