using System.Net;
using System.Text;
using VkMusic.Core.Models;
using VkMusic.Core.Storage;
using VkMusic.Core.Vk;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed class TempDir : IDisposable
{
    public TempDir()
    {
        Path = System.IO.Path.Combine(AppContext.BaseDirectory, "testdata", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path);
    }

    public string Path { get; }

    public void Dispose()
    {
        try { Directory.Delete(Path, recursive: true); } catch { }
    }
}

public sealed class StorageTests : IDisposable
{
    private readonly TempDir _dir = new();

    public void Dispose() => _dir.Dispose();

    [Fact]
    public void DataPaths_CreatesDirectories()
    {
        var root = System.IO.Path.Combine(_dir.Path, "data");
        var paths = new DataPaths(root);

        Assert.True(Directory.Exists(paths.Root));
        Assert.True(Directory.Exists(paths.Cache));
        Assert.True(Directory.Exists(paths.Logs));
        Assert.EndsWith("settings.json", paths.SettingsFile);
    }

    [Fact]
    public void SettingsStore_Roundtrips()
    {
        var file = System.IO.Path.Combine(_dir.Path, "settings.json");
        var store = new SettingsStore(file);
        var defaults = store.Load();
        Assert.Equal("dark", defaults.Theme);
        Assert.Equal("#ffffff", defaults.Accent);

        var changed = store.Load();
        changed.Accent = "#ff0000";
        changed.WindowOpacity = 0.9;
        changed.BlurMode = BlurMode.Acrylic;
        store.Save(changed);

        var reopened = new SettingsStore(file);
        var loaded = reopened.Load();
        Assert.Equal("#ff0000", loaded.Accent);
        Assert.Equal(0.9, loaded.WindowOpacity);
        Assert.Equal(BlurMode.Acrylic, loaded.BlurMode);
    }

    [Fact]
    public void SettingsStore_ResetRestoresDefaults()
    {
        var file = System.IO.Path.Combine(_dir.Path, "settings.json");
        var store = new SettingsStore(file);
        var s = store.Load();
        s.Accent = "#000000";
        store.Save(s);

        var reset = store.Reset();
        Assert.Equal("dark", reset.Theme);
        Assert.Equal("#ffffff", reset.Accent);
        Assert.Equal("#ffffff", store.Load().Accent);
    }

    [Fact]
    public void Settings_NormalizeMigratesLegacyThemesToDarkOrLight()
    {
        var fromGlass = new AppSettings
        {
            Theme = "glass",
            Accent = "#9be56a"
        }.Normalize();

        Assert.Equal("dark", fromGlass.Theme);
        Assert.Equal("#ffffff", fromGlass.Accent);
        Assert.Equal(BlurMode.Acrylic, fromGlass.BlurMode);

        var fromFrost = new AppSettings
        {
            Theme = "frost",
            Accent = "#2f6bff"
        }.Normalize();

        Assert.Equal("light", fromFrost.Theme);
    }

    [Fact]
    public void Settings_NormalizeKeepsExplicitDarkAndLightChoices()
    {
        var dark = new AppSettings
        {
            Theme = "dark",
            Accent = "#ff0000",
            PanelOpacity = 0.8,
            BlurStrength = 12
        }.Normalize();

        Assert.Equal("dark", dark.Theme);
        Assert.Equal("#ff0000", dark.Accent);
        Assert.Equal(0.8, dark.PanelOpacity);
        Assert.Equal(12, dark.BlurStrength);

        var light = new AppSettings
        {
            Theme = "light",
            Accent = "#111114"
        }.Normalize();

        Assert.Equal("light", light.Theme);
        Assert.Equal("#111114", light.Accent);

        var system = new AppSettings { Theme = "system" }.Normalize();
        Assert.Equal("system", system.Theme);
    }

    [Fact]
    public void Settings_WindowOpacity_ClampedToMin20Percent()
    {
        var defaults = new AppSettings().Normalize();
        Assert.InRange(defaults.WindowOpacity, 0.20, 0.99);

        var tooLow = new AppSettings { WindowOpacity = 0.05 }.Normalize();
        Assert.Equal(0.20, tooLow.WindowOpacity, precision: 3);

        var exactMin = new AppSettings { WindowOpacity = 0.20 }.Normalize();
        Assert.Equal(0.20, exactMin.WindowOpacity, precision: 3);

        var mid = new AppSettings { WindowOpacity = 0.35 }.Normalize();
        Assert.Equal(0.35, mid.WindowOpacity, precision: 3);

        var tooHigh = new AppSettings { WindowOpacity = 1.5 }.Normalize();
        Assert.Equal(1.0, tooHigh.WindowOpacity, precision: 3);
    }

    [Fact]
    public void Settings_Background_ClampedProperly()
    {
        var low = new AppSettings { BackgroundOpacity = -0.5, BackgroundBlur = -5 }.Normalize();
        Assert.Equal(0.0, low.BackgroundOpacity, precision: 3);
        Assert.Equal(0.0, low.BackgroundBlur, precision: 3);

        var high = new AppSettings { BackgroundOpacity = 2.0, BackgroundBlur = 99 }.Normalize();
        Assert.Equal(1.0, high.BackgroundOpacity, precision: 3);
        Assert.Equal(40.0, high.BackgroundBlur, precision: 3);

        var mid = new AppSettings { BackgroundOpacity = 0.45, BackgroundBlur = 12 }.Normalize();
        Assert.Equal(0.45, mid.BackgroundOpacity, precision: 3);
        Assert.Equal(12.0, mid.BackgroundBlur, precision: 3);
    }

    [Fact]
    public void SettingsStore_CorruptFileFallsBackToDefaults()
    {
        var file = System.IO.Path.Combine(_dir.Path, "settings.json");
        File.WriteAllText(file, "{ this is not json");

        var store = new SettingsStore(file);
        var loaded = store.Load();

        Assert.Equal("dark", loaded.Theme);
        Assert.Equal("#ffffff", loaded.Accent);
        Assert.NotEmpty(Directory.GetFiles(_dir.Path, "settings.json.corrupt-*"));
    }

    [Fact]
    public void HistoryStore_CapsAndPersists()
    {
        var file = System.IO.Path.Combine(_dir.Path, "history.json");
        var store = new HistoryStore(file, maxEvents: 3);
        var now = DateTimeOffset.UtcNow;
        for (var i = 0; i < 5; i++)
            store.Add(new PlaybackEvent { TrackKey = "1_" + i, Type = PlaybackEventType.Play, AtUtc = now.AddSeconds(i) });

        Assert.Equal(3, store.Events.Count);
        Assert.Equal("1_4", store.Events[^1].TrackKey);

        var reopened = new HistoryStore(file, maxEvents: 3);
        Assert.Equal(3, reopened.Events.Count);
    }

    [Fact]
    public void HistoryStore_BuildStats()
    {
        var store = new HistoryStore(System.IO.Path.Combine(_dir.Path, "h.json"));
        var now = DateTimeOffset.UtcNow;
        store.Add(new PlaybackEvent { TrackKey = "a", Type = PlaybackEventType.Play, AtUtc = now.AddMinutes(-3) });
        store.Add(new PlaybackEvent { TrackKey = "a", Type = PlaybackEventType.Complete, AtUtc = now.AddMinutes(-2) });
        store.Add(new PlaybackEvent { TrackKey = "a", Type = PlaybackEventType.Like, AtUtc = now.AddMinutes(-1) });
        store.Add(new PlaybackEvent { TrackKey = "b", Type = PlaybackEventType.Skip, AtUtc = now });

        var stats = store.BuildStats();
        Assert.Equal(1, stats["a"].Plays);
        Assert.Equal(1, stats["a"].Completes);
        Assert.Equal(1, stats["a"].Likes);
        Assert.True(stats["a"].LastPlayedAt >= now.AddMinutes(-3));
        Assert.Equal(1, stats["b"].Skips);
        Assert.True(stats.TryGetValue("missing", out var missing) == false || missing.Plays == 0);
    }

    [Fact]
    public void HistoryStore_RecentIsDescending()
    {
        var store = new HistoryStore(System.IO.Path.Combine(_dir.Path, "h.json"));
        var now = DateTimeOffset.UtcNow;
        store.Add(new PlaybackEvent { TrackKey = "old", Type = PlaybackEventType.Play, AtUtc = now.AddHours(-2) });
        store.Add(new PlaybackEvent { TrackKey = "new", Type = PlaybackEventType.Play, AtUtc = now });

        var recent = store.Recent(1);
        Assert.Single(recent);
        Assert.Equal("new", recent[0].TrackKey);
    }

    [Fact]
    public void CacheStore_SaveGetRemove()
    {
        var cache = new CacheStore(System.IO.Path.Combine(_dir.Path, "cache"), limitBytes: 1024 * 1024);
        using var content = new MemoryStream(Encoding.UTF8.GetBytes("audio-bytes"));

        var path = cache.Save("1_2", content);

        Assert.True(File.Exists(path));
        Assert.True(cache.Contains("1_2"));
        Assert.Equal(path, cache.GetPath("1_2"));
        Assert.Equal(11, cache.SizeBytes);
        Assert.Equal(1, cache.Count);
        Assert.Single(cache.List());

        cache.Remove("1_2");
        Assert.False(cache.Contains("1_2"));
        Assert.Equal(0, cache.SizeBytes);
    }

    [Fact]
    public async Task CacheStore_SaveAsync()
    {
        var cache = new CacheStore(System.IO.Path.Combine(_dir.Path, "cache"), limitBytes: 1024 * 1024);
        await using var content = new MemoryStream(Encoding.UTF8.GetBytes("x"));
        var path = await cache.SaveAsync("k", content);
        Assert.True(File.Exists(path));
        Assert.True(cache.Contains("k"));
    }

    [Fact]
    public void CacheStore_EnforceLimitRemovesLeastRecentlyUsed()
    {
        var cache = new CacheStore(System.IO.Path.Combine(_dir.Path, "cache"), limitBytes: 1200);
        cache.Save("a", new MemoryStream(new byte[600]));
        cache.Save("b", new MemoryStream(new byte[600]));
        cache.Save("c", new MemoryStream(new byte[600]));
        cache.GetPath("a"); // трогаем a, теперь давнее всех b

        var removed = cache.EnforceLimit();

        Assert.Equal(1, removed);
        Assert.True(cache.Contains("a"));
        Assert.False(cache.Contains("b"));
        Assert.True(cache.Contains("c"));
        Assert.True(cache.SizeBytes <= 1200);
    }

    [Fact]
    public void TokenVault_RoundtripAndClear()
    {
        var vault = new TokenVault(_dir.Path);
        var session = new AuthSession
        {
            AccessToken = "SECRET-TOKEN-123",
            UserId = 42,
            Provider = AuthProvider.OAuth,
            CreatedAt = DateTimeOffset.UtcNow,
            User = new AuthUser { Id = 42, FirstName = "Ivan", LastName = "Petrov" }
        };

        vault.Save(session);
        Assert.True(vault.Exists);

        var raw = File.ReadAllBytes(vault.FilePath);
        var asText = Encoding.UTF8.GetString(raw);
        Assert.DoesNotContain("SECRET-TOKEN-123", asText);

        var loaded = vault.Load();
        Assert.NotNull(loaded);
        Assert.Equal("SECRET-TOKEN-123", loaded!.AccessToken);
        Assert.Equal(42, loaded.UserId);
        Assert.Equal("Ivan", loaded.User.FirstName);

        vault.Clear();
        Assert.False(vault.Exists);
        Assert.Null(vault.Load());
    }

    [Fact]
    public void TokenVault_CorruptFileReturnsNull()
    {
        var vault = new TokenVault(_dir.Path);
        File.WriteAllText(vault.FilePath, "garbage");
        Assert.Null(vault.Load());
    }

    [Fact]
    public void LayoutStore_Roundtrip()
    {
        var file = System.IO.Path.Combine(_dir.Path, "layouts.json");
        var store = new LayoutStore(file);
        Assert.Empty(store.Names);

        store.Save("Стандарт", "{\"version\":1}");
        store.Save("Night", "{\"version\":1,\"x\":1}");

        Assert.Equal(2, store.Names.Count);
        Assert.Contains("Стандарт", store.Names);
        Assert.Equal("{\"version\":1}", store.Get("Стандарт"));

        store.Delete("Night");
        Assert.Single(store.Names);
        Assert.Null(store.Get("Night"));
    }
}
