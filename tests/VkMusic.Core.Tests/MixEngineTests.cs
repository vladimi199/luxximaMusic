using VkMusic.Core.Mix;
using VkMusic.Core.Models;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed class FakeClock : TimeProvider
{
    public DateTimeOffset UtcNow { get; set; } = new(2026, 5, 1, 12, 0, 0, TimeSpan.Zero);
    public override DateTimeOffset GetUtcNow() => UtcNow;
}

public sealed class MixEngineTests
{
    private static Track T(string key, string artist, string genre, int year = 2020, double energy = 0.5, int duration = 200) => new()
    {
        Key = key,
        Id = long.Parse(key.Split('_')[1]),
        OwnerId = long.Parse(key.Split('_')[0]),
        Title = "Title " + key,
        Artist = artist,
        Album = "Album",
        Genre = genre,
        Year = year,
        Energy = energy,
        DurationSec = duration,
        Url = "https://example.com/" + key + ".mp3",
        Available = true
    };

    private static PlaybackEvent Ev(string key, PlaybackEventType type, DateTimeOffset at) =>
        new() { TrackKey = key, Type = type, AtUtc = at };

    private static IReadOnlyList<Track> Candidates() =>
    [
        T("1_1", "Alpha", "Rock", 2020, 0.5),
        T("1_2", "Alpha", "Rock", 2021, 0.55),
        T("1_3", "Beta", "Pop", 2019, 0.6),
        T("1_4", "Beta", "Pop", 2018, 0.45),
        T("1_5", "Gamma", "Jazz", 2022, 0.3),
        T("1_6", "Delta", "Electronic", 2023, 0.8),
        T("1_7", "Epsilon", "Rock", 2017, 0.5),
        T("1_8", "Zeta", "Hip-Hop", 2024, 0.7),
        T("1_9", "Eta", "Pop", 2016, 0.4),
        T("1_10", "Theta", "Jazz", 2015, 0.35)
    ];

    [Fact]
    public void Queue_EmptyCandidates_ReturnsEmpty()
    {
        var engine = new MixEngine(clock: new FakeClock());
        var queue = engine.BuildQueue([], [], new MixOptions { Count = 10 });
        Assert.Empty(queue);
    }

    [Fact]
    public void Queue_RespectsCountAndUniqueness()
    {
        var engine = new MixEngine(clock: new FakeClock());
        var queue = engine.BuildQueue(Candidates(), [], new MixOptions { Count = 5 });

        Assert.Equal(5, queue.Count);
        Assert.Equal(5, queue.Select(q => q.Track.Key).Distinct().Count());
    }

    [Fact]
    public void Queue_DeterministicBySeed()
    {
        var clock = new FakeClock();
        var engine = new MixEngine(clock: clock);
        var a = engine.BuildQueue(Candidates(), [], new MixOptions { Count = 8, Seed = 7 });
        var b = engine.BuildQueue(Candidates(), [], new MixOptions { Count = 8, Seed = 7 });
        var c = engine.BuildQueue(Candidates(), [], new MixOptions { Count = 8, Seed = 8 });

        Assert.Equal(a.Select(x => x.Track.Key), b.Select(x => x.Track.Key));
        Assert.NotEqual(a.Select(x => x.Track.Key), c.Select(x => x.Track.Key));
    }

    [Fact]
    public void Queue_ExcludesRequestedKeys()
    {
        var engine = new MixEngine(clock: new FakeClock());
        var queue = engine.BuildQueue(Candidates(), [], new MixOptions
        {
            Count = 10,
            ExcludeKeys = ["1_1", "1_2"]
        });

        Assert.DoesNotContain(queue, q => q.Track.Key is "1_1" or "1_2");
    }

    [Fact]
    public void Queue_PrefersLikedArtist()
    {
        var clock = new FakeClock();
        var history = new[]
        {
            Ev("1_1", PlaybackEventType.Like, clock.UtcNow.AddHours(-2)),
            Ev("1_1", PlaybackEventType.Complete, clock.UtcNow.AddHours(-2))
        };
        var engine = new MixEngine(clock: clock);
        var queue = engine.BuildQueue(Candidates(), history, new MixOptions { Count = 10, Novelty = 0 });
        var scores = queue.ToDictionary(q => q.Track.Key, q => q.Score);

        // Лайк и полное прослушивание трека Alpha должны поднять его же выше незнакомого.
        Assert.True(scores["1_1"] > scores["1_8"], "liked track must outrank unknown track");
    }

    [Fact]
    public void Queue_NoveltySwitchesPreference()
    {
        var clock = new FakeClock();
        var history = new[]
        {
            Ev("1_1", PlaybackEventType.Like, clock.UtcNow.AddDays(-1)),
            Ev("1_1", PlaybackEventType.Complete, clock.UtcNow.AddDays(-1)),
            Ev("1_1", PlaybackEventType.Play, clock.UtcNow.AddDays(-1))
        };
        var engine = new MixEngine(clock: clock);

        var familiar = engine.BuildQueue(Candidates(), history, new MixOptions { Count = 10, Novelty = 0 });
        var discovery = engine.BuildQueue(Candidates(), history, new MixOptions { Count = 10, Novelty = 1 });

        var familiarFirst = familiar[0].Track.Key;
        var discoveryFirst = discovery[0].Track.Key;

        Assert.Equal("1_1", familiarFirst);
        Assert.NotEqual("1_1", discoveryFirst);
    }

    [Fact]
    public void Queue_SkipsLowerScore()
    {
        var clock = new FakeClock();
        var history = new[]
        {
            Ev("1_6", PlaybackEventType.Skip, clock.UtcNow.AddMinutes(-10)),
            Ev("1_6", PlaybackEventType.Skip, clock.UtcNow.AddMinutes(-30))
        };
        var engine = new MixEngine(clock: clock);
        var queue = engine.BuildQueue(Candidates(), history, new MixOptions { Count = 10, Novelty = 0 });
        var scores = queue.ToDictionary(q => q.Track.Key, q => q.Score);

        Assert.True(scores["1_6"] < scores["1_5"], "repeatedly skipped track must score below untouched one");
    }

    [Fact]
    public void Queue_AvoidsArtistRepeatWithinGap()
    {
        var clock = new FakeClock();
        var engine = new MixEngine(clock: clock);
        var queue = engine.BuildQueue(Candidates(), [], new MixOptions { Count = 9, ArtistGap = 3 });

        for (var i = 0; i < queue.Count; i++)
        for (var j = i + 1; j < Math.Min(queue.Count, i + 3); j++)
            Assert.NotEqual(queue[i].Track.Artist, queue[j].Track.Artist);
    }

    [Fact]
    public void Queue_LimitsGenreInSlidingWindow()
    {
        var clock = new FakeClock();
        var engine = new MixEngine(clock: clock);
        var queue = engine.BuildQueue(Candidates(), [], new MixOptions
        {
            Count = 8,
            GenreWindow = 4,
            MaxSameGenreInWindow = 2
        });

        for (var start = 0; start + 4 <= queue.Count; start++)
        {
            var window = queue.Skip(start).Take(4).ToList();
            Assert.True(window.GroupBy(x => x.Track.Genre).All(g => g.Count() <= 2),
                "no more than 2 tracks of one genre within a 4-track window");
        }
    }

    [Fact]
    public void Queue_RespectsEnergyJump()
    {
        var clock = new FakeClock();
        var engine = new MixEngine(clock: clock);
        var queue = engine.BuildQueue(Candidates(), [], new MixOptions
        {
            Count = 10,
            MaxEnergyJump = 0.2,
            ArtistGap = 1,
            GenreWindow = 0
        });

        for (var i = 1; i < queue.Count; i++)
            Assert.True(Math.Abs((queue[i].Track.Energy ?? 0) - (queue[i - 1].Track.Energy ?? 0)) <= 0.2 + 1e-9,
                $"energy jump {queue[i - 1].Track.Key}->{queue[i].Track.Key}");
    }

    [Fact]
    public void Queue_SkipsUnavailableTracks()
    {
        var candidates = Candidates().ToList();
        candidates[0].Available = false;
        var engine = new MixEngine(clock: new FakeClock());
        var queue = engine.BuildQueue(candidates, [], new MixOptions { Count = 10 });
        Assert.DoesNotContain(queue, q => q.Track.Key == candidates[0].Key);
    }

    [Fact]
    public void Queue_ReasonIsNotEmpty()
    {
        var engine = new MixEngine(clock: new FakeClock());
        var queue = engine.BuildQueue(Candidates(), [], new MixOptions { Count = 3 });
        Assert.All(queue, q => Assert.False(string.IsNullOrWhiteSpace(q.Reason)));
    }
}
