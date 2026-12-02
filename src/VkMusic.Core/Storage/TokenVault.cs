using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using VkMusic.Core.Models;

namespace VkMusic.Core.Storage;

/// <summary>Хранит сессию на диске в конверте DPAPI (CurrentUser).</summary>
public sealed class TokenVault
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("VkMusicDesktop.v1");
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    public TokenVault(string directory, string fileName = "session.dat")
    {
        Directory = Path.GetFullPath(directory);
        FilePath = Path.Combine(Directory, fileName);
        System.IO.Directory.CreateDirectory(Directory);
    }

    public string Directory { get; }
    public string FilePath { get; }
    public bool Exists => File.Exists(FilePath);

    public void Save(AuthSession session)
    {
        var payload = new VaultPayload
        {
            AccessToken = session.AccessToken,
            UserId = session.UserId,
            Provider = session.Provider,
            UserAgent = session.UserAgent,
            CreatedAt = session.CreatedAt,
            ExpiresAt = session.ExpiresAt,
            AudioAvailable = session.AudioAvailable,
            Warning = session.Warning,
            User = session.User
        };

        var json = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions);
        var protectedBytes = ProtectedData.Protect(json, Entropy, DataProtectionScope.CurrentUser);
        var tmp = FilePath + ".tmp";
        File.WriteAllBytes(tmp, protectedBytes);
        File.Move(tmp, FilePath, overwrite: true);
        CryptographicOperations.ZeroMemory(json);
    }

    public AuthSession? Load()
    {
        if (!Exists) return null;
        try
        {
            var protectedBytes = File.ReadAllBytes(FilePath);
            var json = ProtectedData.Unprotect(protectedBytes, Entropy, DataProtectionScope.CurrentUser);
            var payload = JsonSerializer.Deserialize<VaultPayload>(json, JsonOptions);
            if (payload is null || string.IsNullOrEmpty(payload.AccessToken)) return null;

            return new AuthSession
            {
                AccessToken = payload.AccessToken,
                UserId = payload.UserId,
                Provider = payload.Provider,
                UserAgent = payload.UserAgent,
                CreatedAt = payload.CreatedAt,
                ExpiresAt = payload.ExpiresAt,
                AudioAvailable = payload.AudioAvailable,
                Warning = payload.Warning,
                User = payload.User ?? new AuthUser()
            };
        }
        catch (Exception ex) when (ex is CryptographicException or JsonException or IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    public void Clear()
    {
        if (Exists) File.Delete(FilePath);
    }

    private sealed class VaultPayload
    {
        public string AccessToken { get; set; } = "";
        public long UserId { get; set; }
        public AuthProvider Provider { get; set; }
        public string? UserAgent { get; set; }
        public DateTimeOffset CreatedAt { get; set; }
        public DateTimeOffset? ExpiresAt { get; set; }
        public bool AudioAvailable { get; set; }
        public string? Warning { get; set; }
        public AuthUser? User { get; set; }
    }
}
