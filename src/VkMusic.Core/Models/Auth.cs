using System.Text.Json.Serialization;

namespace VkMusic.Core.Models;

public enum AuthProvider
{
    Demo = 0,
    OAuth = 1,
    Password = 2,
    ManualToken = 3
}

public sealed class AuthUser
{
    public long Id { get; set; }
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public string? Photo { get; set; }
    public string? ScreenName { get; set; }

    public string FullName => $"{FirstName} {LastName}".Trim();
}

public sealed class AuthSession
{
    [JsonIgnore]
    public string AccessToken { get; set; } = "";

    public long UserId { get; set; }
    public AuthProvider Provider { get; set; }
    public string? UserAgent { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ExpiresAt { get; set; }
    public bool AudioAvailable { get; set; }
    public string? Warning { get; set; }
    public AuthUser User { get; set; } = new();
    public bool IsDemo => Provider == AuthProvider.Demo;
}

public enum AuthStatus
{
    Done = 0,
    NeedSmsCode = 1,
    NeedTwoFactor = 2,
    Failed = 3
}

public sealed class AuthResult
{
    public AuthStatus Status { get; set; }
    public string? Message { get; set; }
    public AuthSession? Session { get; set; }
    public string? ChallengeId { get; set; }

    public static AuthResult Ok(AuthSession session) => new() { Status = AuthStatus.Done, Session = session };
    public static AuthResult Need(AuthStatus status, string message, string? challengeId = null) =>
        new() { Status = status, Message = message, ChallengeId = challengeId };
    public static AuthResult Fail(string message) => new() { Status = AuthStatus.Failed, Message = message };
}

/// <summary>Публичная информация о сессии — без токена.</summary>
public sealed class AuthInfo
{
    public bool Authenticated { get; set; }
    public bool Demo { get; set; }
    public AuthUser? User { get; set; }
    public bool AudioAvailable { get; set; }
    public AuthProvider Provider { get; set; }
    public string? Warning { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
}
