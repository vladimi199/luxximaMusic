using VkMusic.Core.Models;

namespace VkMusic.Core.Auth;

public interface IVkAuthService
{
    Task<AuthResult> StartPasswordAsync(string login, string password, CancellationToken ct = default);
    Task<AuthResult> SubmitCodeAsync(string code, string? twoFactorPassword = null, CancellationToken ct = default);
    Task<AuthSession> ImportTokenAsync(string token, CancellationToken ct = default);
    Task<AuthSession> ValidateTokenAsync(string token, AuthProvider provider, CancellationToken ct = default);
    AuthSession CreateDemoSession();
}
