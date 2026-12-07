namespace VkMusic.Core.Accounts;

/// <summary>Локальный аккаунт приложения. Не связан с VK: VK подключается отдельно.</summary>
public sealed record AppUser(long Id, string Email, string DisplayName, DateTimeOffset CreatedAt);

public sealed record AppSession(string Token, AppUser User, DateTimeOffset ExpiresAt);

public sealed record UserPlaylist(long Id, string Title, IReadOnlyList<string> TrackKeys, DateTimeOffset CreatedAt);

public sealed class AccountException(string message) : Exception(message);
