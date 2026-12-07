using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.Sqlite;

namespace VkMusic.Core.Accounts;

/// <summary>
/// Локальная база пользователей приложения: аккаунты, сессии, лайки и плейлисты.
/// Пароли — PBKDF2-SHA256, сессионные cookie — только в виде SHA-256 хэша.
/// </summary>
public sealed class AccountStore : IDisposable
{
    private const int PasswordIterations = 120_000;
    private readonly SqliteConnection _db;
    private readonly object _sync = new();

    public AccountStore(string databasePath)
    {
        var directory = Path.GetDirectoryName(Path.GetFullPath(databasePath));
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);

        _db = new SqliteConnection($"Data Source={databasePath};Cache=Shared");
        _db.Open();
        using var pragma = _db.CreateCommand();
        pragma.CommandText = "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;";
        pragma.ExecuteNonQuery();
        Migrate();
    }

    public AppUser Register(string email, string password, string? displayName = null)
    {
        email = NormalizeEmail(email);
        if (!email.Contains('@') || email.Length < 5) throw new AccountException("Введите корректный e-mail.");
        if (password.Length < 8) throw new AccountException("Пароль должен быть не короче 8 символов.");

        lock (_sync)
        {
            using (var check = _db.CreateCommand())
            {
                check.CommandText = "SELECT 1 FROM users WHERE email = $email";
                check.Parameters.AddWithValue("$email", email);
                if (check.ExecuteScalar() is not null) throw new AccountException("Аккаунт с таким e-mail уже существует.");
            }

            var salt = RandomNumberGenerator.GetBytes(16);
            var hash = HashPassword(password, salt);
            var name = string.IsNullOrWhiteSpace(displayName) ? email.Split('@')[0] : displayName.Trim();

            using var insert = _db.CreateCommand();
            insert.CommandText = """
                INSERT INTO users (email, display_name, password_hash, password_salt, created_at)
                VALUES ($email, $name, $hash, $salt, $created);
                SELECT last_insert_rowid();
                """;
            insert.Parameters.AddWithValue("$email", email);
            insert.Parameters.AddWithValue("$name", name);
            insert.Parameters.AddWithValue("$hash", Convert.ToBase64String(hash));
            insert.Parameters.AddWithValue("$salt", Convert.ToBase64String(salt));
            insert.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
            var id = Convert.ToInt64(insert.ExecuteScalar());
            return new AppUser(id, email, name, DateTimeOffset.UtcNow);
        }
    }

    public AppUser? Login(string email, string password)
    {
        email = NormalizeEmail(email);
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = "SELECT id, display_name, password_hash, password_salt, created_at FROM users WHERE email = $email";
            command.Parameters.AddWithValue("$email", email);
            using var reader = command.ExecuteReader();
            if (!reader.Read()) return null;

            var salt = Convert.FromBase64String(reader.GetString(3));
            var expected = Convert.FromBase64String(reader.GetString(2));
            var actual = HashPassword(password, salt);
            if (!CryptographicOperations.FixedTimeEquals(actual, expected)) return null;

            return new AppUser(reader.GetInt64(0), email, reader.GetString(1), DateTimeOffset.Parse(reader.GetString(4)));
        }
    }

    public AppUser EnsureDemoUser()
    {
        lock (_sync)
        {
            using var find = _db.CreateCommand();
            find.CommandText = "SELECT id, display_name, created_at FROM users WHERE email = 'demo@vk.local'";
            using var reader = find.ExecuteReader();
            if (reader.Read())
                return new AppUser(reader.GetInt64(0), "demo@vk.local", reader.GetString(1), DateTimeOffset.Parse(reader.GetString(2)));
        }

        return Register("demo@vk.local", "local-demo-" + Convert.ToHexString(RandomNumberGenerator.GetBytes(8)), "Демо");
    }

    public AppSession CreateSession(AppUser user, TimeSpan? lifetime = null)
    {
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        var expires = DateTimeOffset.UtcNow.Add(lifetime ?? TimeSpan.FromDays(30));
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = "INSERT INTO user_sessions (token_hash, user_id, expires_at) VALUES ($hash, $user, $expires)";
            command.Parameters.AddWithValue("$hash", HashToken(token));
            command.Parameters.AddWithValue("$user", user.Id);
            command.Parameters.AddWithValue("$expires", expires.ToString("O"));
            command.ExecuteNonQuery();
        }

        return new AppSession(token, user, expires);
    }

    public AppUser? ResolveSession(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return null;
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = """
                SELECT u.id, u.email, u.display_name, u.created_at, s.expires_at
                FROM user_sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = $hash
                """;
            command.Parameters.AddWithValue("$hash", HashToken(token));
            using var reader = command.ExecuteReader();
            if (!reader.Read()) return null;
            if (DateTimeOffset.Parse(reader.GetString(4)) <= DateTimeOffset.UtcNow) return null;
            return new AppUser(reader.GetInt64(0), reader.GetString(1), reader.GetString(2), DateTimeOffset.Parse(reader.GetString(3)));
        }
    }

    public void RevokeSession(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return;
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = "DELETE FROM user_sessions WHERE token_hash = $hash";
            command.Parameters.AddWithValue("$hash", HashToken(token));
            command.ExecuteNonQuery();
        }
    }

    /// <summary>Возвращает true, если трек теперь в лайках.</summary>
    public bool ToggleLike(long userId, string trackKey)
    {
        if (string.IsNullOrWhiteSpace(trackKey)) throw new AccountException("Не указан трек.");
        lock (_sync)
        {
            using (var check = _db.CreateCommand())
            {
                check.CommandText = "SELECT 1 FROM likes WHERE user_id = $user AND track_key = $key";
                check.Parameters.AddWithValue("$user", userId);
                check.Parameters.AddWithValue("$key", trackKey);
                if (check.ExecuteScalar() is not null)
                {
                    using var remove = _db.CreateCommand();
                    remove.CommandText = "DELETE FROM likes WHERE user_id = $user AND track_key = $key";
                    remove.Parameters.AddWithValue("$user", userId);
                    remove.Parameters.AddWithValue("$key", trackKey);
                    remove.ExecuteNonQuery();
                    return false;
                }
            }

            using var insert = _db.CreateCommand();
            insert.CommandText = "INSERT INTO likes (user_id, track_key, created_at) VALUES ($user, $key, $created)";
            insert.Parameters.AddWithValue("$user", userId);
            insert.Parameters.AddWithValue("$key", trackKey);
            insert.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
            insert.ExecuteNonQuery();
            return true;
        }
    }

    public HashSet<string> GetLikes(long userId)
    {
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = "SELECT track_key FROM likes WHERE user_id = $user";
            command.Parameters.AddWithValue("$user", userId);
            using var reader = command.ExecuteReader();
            var result = new HashSet<string>(StringComparer.Ordinal);
            while (reader.Read()) result.Add(reader.GetString(0));
            return result;
        }
    }

    public void LinkVk(long userId, long vkUserId, string displayName)
    {
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = """
                INSERT INTO vk_links (user_id, vk_user_id, display_name, linked_at)
                VALUES ($user, $vk, $name, $at)
                ON CONFLICT(user_id) DO UPDATE SET
                    vk_user_id = excluded.vk_user_id,
                    display_name = excluded.display_name,
                    linked_at = excluded.linked_at
                """;
            command.Parameters.AddWithValue("$user", userId);
            command.Parameters.AddWithValue("$vk", vkUserId);
            command.Parameters.AddWithValue("$name", displayName);
            command.Parameters.AddWithValue("$at", DateTimeOffset.UtcNow.ToString("O"));
            command.ExecuteNonQuery();
        }
    }

    public long? GetLinkedVkUserId(long userId)
    {
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = "SELECT vk_user_id FROM vk_links WHERE user_id = $user";
            command.Parameters.AddWithValue("$user", userId);
            var value = command.ExecuteScalar();
            return value is null or DBNull ? null : Convert.ToInt64(value);
        }
    }

    public UserPlaylist CreatePlaylist(long userId, string title)
    {
        title = title.Trim();
        if (title.Length == 0) throw new AccountException("Введите название плейлиста.");
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = """
                INSERT INTO user_playlists (user_id, title, created_at) VALUES ($user, $title, $created);
                SELECT last_insert_rowid();
                """;
            command.Parameters.AddWithValue("$user", userId);
            command.Parameters.AddWithValue("$title", title[..Math.Min(80, title.Length)]);
            command.Parameters.AddWithValue("$created", DateTimeOffset.UtcNow.ToString("O"));
            var id = Convert.ToInt64(command.ExecuteScalar());
            return new UserPlaylist(id, title, Array.Empty<string>(), DateTimeOffset.UtcNow);
        }
    }

    public IReadOnlyList<UserPlaylist> GetPlaylists(long userId)
    {
        lock (_sync)
        {
            var result = new List<UserPlaylist>();
            using var command = _db.CreateCommand();
            command.CommandText = "SELECT id, title, created_at FROM user_playlists WHERE user_id = $user ORDER BY id DESC";
            command.Parameters.AddWithValue("$user", userId);
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                var id = reader.GetInt64(0);
                result.Add(new UserPlaylist(id, reader.GetString(1), GetPlaylistTracks(userId, id), DateTimeOffset.Parse(reader.GetString(2))));
            }
            return result;
        }
    }

    public IReadOnlyList<string> GetPlaylistTracks(long userId, long playlistId)
    {
        lock (_sync)
        {
            using var command = _db.CreateCommand();
            command.CommandText = """
                SELECT track_key FROM playlist_tracks
                WHERE user_id = $user AND playlist_id = $playlist
                ORDER BY position
                """;
            command.Parameters.AddWithValue("$user", userId);
            command.Parameters.AddWithValue("$playlist", playlistId);
            using var reader = command.ExecuteReader();
            var result = new List<string>();
            while (reader.Read()) result.Add(reader.GetString(0));
            return result;
        }
    }

    public void AddTrackToPlaylist(long userId, long playlistId, string trackKey)
    {
        lock (_sync)
        {
            using var next = _db.CreateCommand();
            next.CommandText = "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE user_id = $user AND playlist_id = $playlist";
            next.Parameters.AddWithValue("$user", userId);
            next.Parameters.AddWithValue("$playlist", playlistId);
            var position = Convert.ToInt32(next.ExecuteScalar());

            using var insert = _db.CreateCommand();
            insert.CommandText = """
                INSERT OR IGNORE INTO playlist_tracks (user_id, playlist_id, track_key, position)
                VALUES ($user, $playlist, $key, $position)
                """;
            insert.Parameters.AddWithValue("$user", userId);
            insert.Parameters.AddWithValue("$playlist", playlistId);
            insert.Parameters.AddWithValue("$key", trackKey);
            insert.Parameters.AddWithValue("$position", position);
            insert.ExecuteNonQuery();
        }
    }

    public void Dispose() => _db.Dispose();

    private void Migrate()
    {
        using var command = _db.CreateCommand();
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS likes (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (user_id, track_key)
            );
            CREATE TABLE IF NOT EXISTS user_playlists (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS playlist_tracks (
                user_id INTEGER NOT NULL,
                playlist_id INTEGER NOT NULL REFERENCES user_playlists(id) ON DELETE CASCADE,
                track_key TEXT NOT NULL,
                position INTEGER NOT NULL,
                PRIMARY KEY (user_id, playlist_id, track_key)
            );
            CREATE TABLE IF NOT EXISTS vk_links (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                vk_user_id INTEGER NOT NULL,
                display_name TEXT,
                linked_at TEXT NOT NULL
            );
            """;
        command.ExecuteNonQuery();
    }

    private static string NormalizeEmail(string email) => (email ?? "").Trim().ToLowerInvariant();

    private static byte[] HashPassword(string password, byte[] salt) =>
        Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, PasswordIterations, HashAlgorithmName.SHA256, 32);

    private static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();
}
