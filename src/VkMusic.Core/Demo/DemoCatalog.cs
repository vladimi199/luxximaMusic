using VkMusic.Core.Models;

namespace VkMusic.Core.Demo;

/// <summary>Демо-каталог: позволяет играть музыку без VK-аккаунта и без сети.</summary>
public static class DemoCatalog
{
    private static readonly Dictionary<string, byte[]> AudioCache = new(StringComparer.Ordinal);
    private static readonly object Sync = new();

    public const long DemoOwnerId = 100;

    public static IReadOnlyList<Track> Tracks { get; } = BuildTracks();

    public static List<Playlist> CreatePlaylists() =>
    [
        new()
        {
            Key = "demo_pl_1", Id = 1, OwnerId = DemoOwnerId, Title = "Night Drive",
            Description = "Синтвейв для ночной дороги", Count = 4,
            Tracks = Pick("demo_1", "demo_5", "demo_2", "demo_10")
        },
        new()
        {
            Key = "demo_pl_2", Id = 2, OwnerId = DemoOwnerId, Title = "Фокус",
            Description = "Тихий фон для работы", Count = 4,
            Tracks = Pick("demo_3", "demo_8", "demo_7", "demo_9")
        },
        new()
        {
            Key = "demo_pl_3", Id = 3, OwnerId = DemoOwnerId, Title = "Летнее утро",
            Description = "Тёплое и светлое", Count = 4,
            Tracks = Pick("demo_6", "demo_8", "demo_4", "demo_10")
        }
    ];

    public static Track? Find(string key) =>
        Tracks.FirstOrDefault(t => string.Equals(t.Key, key, StringComparison.Ordinal));

    public static Playlist? FindPlaylist(string key) =>
        CreatePlaylists().FirstOrDefault(p =>
            string.Equals(p.Key, key, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(p.Id.ToString(), key, StringComparison.Ordinal));

    public static byte[] AudioFor(string key)
    {
        lock (Sync)
        {
            if (AudioCache.TryGetValue(key, out var cached)) return cached;
            var track = Find(key);
            var index = track is null ? 1 : (int)track.Id;
            var bytes = GenerateWav(index);
            AudioCache[key] = bytes;
            return bytes;
        }
    }

    private static List<Track> Pick(params string[] keys) =>
        keys.Select(Find).Where(t => t is not null).Select(t => t!).ToList();

    private static IReadOnlyList<Track> BuildTracks()
    {
        var rows = new (string Title, string Artist, string Genre, int Year, double Energy, double Bpm, int Duration)[]
        {
            ("Night Drive", "Neon Tape", "Synthwave", 2024, 0.55, 112, 26),
            ("Полёт", "Aurora Waves", "Electronic", 2023, 0.75, 124, 26),
            ("Тихий дождь", "Lo-Fi Room", "Lo-Fi", 2022, 0.30, 82, 26),
            ("Северный ветер", "Кай", "Indie", 2021, 0.60, 118, 26),
            ("Без сна", "Neon Tape", "Synthwave", 2025, 0.65, 116, 26),
            ("Летний свет", "Sunfield", "Pop", 2020, 0.70, 120, 26),
            ("Глубина", "Aurora Waves", "Electronic", 2024, 0.45, 96, 26),
            ("Утро", "Lo-Fi Room", "Lo-Fi", 2019, 0.25, 76, 26),
            ("Мираж", "Кай", "Indie", 2023, 0.50, 104, 26),
            ("Орбита", "Sunfield", "Pop", 2022, 0.80, 128, 26)
        };

        var tracks = new List<Track>(rows.Length);
        for (var i = 0; i < rows.Length; i++)
        {
            var row = rows[i];
            var id = i + 1;
            tracks.Add(new Track
            {
                Key = $"demo_{id}",
                Id = id,
                OwnerId = DemoOwnerId,
                Title = row.Title,
                Artist = row.Artist,
                Album = "Demo Sessions",
                DurationSec = row.Duration,
                Genre = row.Genre,
                Year = row.Year,
                Energy = row.Energy,
                Bpm = row.Bpm,
                Url = $"/api/stream/demo_{id}",
                IsDemo = true,
                Available = true
            });
        }

        return tracks;
    }

    /// <summary>Генерирует короткий WAV (аккордовая арпеджио-петля) без внешних зависимостей.</summary>
    private static byte[] GenerateWav(int index)
    {
        const int sampleRate = 22050;
        const int seconds = 26;
        const int channels = 1;
        const int bits = 16;
        var sampleCount = sampleRate * seconds;
        var dataSize = sampleCount * channels * bits / 8;

        using var ms = new MemoryStream(44 + dataSize);
        using var w = new BinaryWriter(ms);
        w.Write("RIFF"u8);
        w.Write(36 + dataSize);
        w.Write("WAVE"u8);
        w.Write("fmt "u8);
        w.Write(16);
        w.Write((short)1);
        w.Write((short)channels);
        w.Write(sampleRate);
        w.Write(sampleRate * channels * bits / 8);
        w.Write((short)(channels * bits / 8));
        w.Write((short)bits);
        w.Write("data"u8);
        w.Write(dataSize);

        // Пентатоника, сдвинутая по треку: у каждого демо-трека своя тональность.
        double[] scale = [0, 2, 4, 7, 9, 12, 14, 16];
        var root = 110.0 * Math.Pow(2, (index % 6) / 12.0);
        var stepSec = 0.32;
        var sequence = new[] { 0, 2, 4, 2, 5, 4, 3, 1, 0, 3, 5, 4 };

        for (var n = 0; n < sampleCount; n++)
        {
            var t = n / (double)sampleRate;
            var step = (int)(t / stepSec);
            var note = scale[sequence[step % sequence.Length] % scale.Length];
            var freq = root * Math.Pow(2, note / 12.0);
            var within = t - step * stepSec;
            var envelope = Math.Exp(-within * 4.5);

            var pad = Math.Sin(2 * Math.PI * freq * 0.5 * t) * 0.12;
            var lead = Math.Sin(2 * Math.PI * freq * t) * 0.22 * envelope;
            var fifth = Math.Sin(2 * Math.PI * freq * 1.5 * t) * 0.10 * envelope;
            var bass = Math.Sin(2 * Math.PI * (root / 2) * t) * 0.10;

            var fade = Math.Min(1, Math.Min(t / 1.5, (seconds - t) / 2.0));
            var sample = (pad + lead + fifth + bass) * 0.7 * fade;
            w.Write((short)(Math.Clamp(sample, -1, 1) * short.MaxValue));
        }

        w.Flush();
        return ms.ToArray();
    }
}
