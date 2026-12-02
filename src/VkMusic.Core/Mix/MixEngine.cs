using VkMusic.Core.Models;

namespace VkMusic.Core.Mix;

public sealed record MixWeights
{
    public double LikeBoost { get; init; } = 2.0;
    public double CompleteBoost { get; init; } = 0.4;
    public double PlayBoost { get; init; } = 0.15;
    public double SkipPenalty { get; init; } = 1.2;
    public double RepeatSkipPenalty { get; init; } = 2.4;
    public double NoveltyBoost { get; init; } = 3.0;
    public double FamiliarBoost { get; init; } = 0.15;
    public double SimilarityGenre { get; init; } = 0.6;
    public double SimilarityArtist { get; init; } = 0.35;
    public double SimilarityYear { get; init; } = 0.2;
    public double Cooccurrence { get; init; } = 0.3;
    public double RecencyHalfLifeHours { get; init; } = 168;
}

public sealed record MixOptions
{
    public int Count { get; init; } = 40;
    public double Novelty { get; init; } = 0.5;
    public int Seed { get; init; } = 1;
    public int RecentTrackWindow { get; init; } = 20;
    public int ArtistGap { get; init; } = 3;
    public int GenreWindow { get; init; } = 6;
    public int MaxSameGenreInWindow { get; init; } = 2;
    public double MaxEnergyJump { get; init; } = 0.35;
    public IReadOnlyCollection<string>? ExcludeKeys { get; init; }
    public IReadOnlyCollection<string>? LikedKeys { get; init; }
}

public sealed record MixItem(Track Track, double Score, string Reason);

/// <summary>Детерминированный генератор очереди VK Mix.</summary>
public sealed class MixEngine
{
    private readonly MixWeights _weights;
    private readonly TimeProvider _clock;

    public MixEngine(MixWeights? weights = null, TimeProvider? clock = null)
    {
        _weights = weights ?? new MixWeights();
        _clock = clock ?? TimeProvider.System;
    }

    public MixWeights Weights => _weights;

    public IReadOnlyList<MixItem> BuildQueue(
        IReadOnlyList<Track> candidates,
        IReadOnlyList<PlaybackEvent> history,
        MixOptions options)
    {
        if (options.Count <= 0) return [];

        var now = _clock.GetUtcNow();
        var exclude = new HashSet<string>(options.ExcludeKeys ?? [], StringComparer.Ordinal);
        var stats = Aggregate(history);
        var profile = BuildProfile(candidates, stats);

        var pool = candidates
            .Where(c => c is not null
                        && c.Available
                        && !string.IsNullOrWhiteSpace(c.Key)
                        && !exclude.Contains(c.Key)
                        && (!string.IsNullOrWhiteSpace(c.Url) || c.Cached))
            .GroupBy(c => c.Key, StringComparer.Ordinal)
            .Select(g => g.First())
            .ToList();

        if (pool.Count == 0) return [];

        var rng = new Random(options.Seed);
        var scored = pool
            .Select((track, order) => new Scored(track, order, Score(track, stats, profile, options, now) + rng.NextDouble() * 0.6 - 0.3))
            .OrderByDescending(s => s.Score)
            .ThenBy(s => s.Order)
            .ToList();

        var picked = BeamSearch(scored, options) ?? Greedy(scored, options);
        picked = picked.Select(p => p with { Reason = Reason(p.Track, stats, profile, options) }).ToList();

        return picked.Select(p => new MixItem(p.Track, Math.Round(p.Score, 4), p.Reason)).ToList();
    }

    private const int BeamWidth = 48;
    private const int ExpansionsPerState = 10;

    private List<Picked>? BeamSearch(IReadOnlyList<Scored> scored, MixOptions options)
    {
        var target = Math.Min(options.Count, scored.Count);
        if (target == 0) return [];

        var beams = new List<BeamState> { BeamState.Empty };
        for (var depth = 0; depth < target; depth++)
        {
            var next = new List<BeamState>(BeamWidth * ExpansionsPerState);
            foreach (var state in beams)
            {
                var added = 0;
                foreach (var candidate in scored)
                {
                    if (state.Used.Contains(candidate.Track.Key)) continue;
                    if (ViolatesArtistGap(candidate.Track, state.Picked, options.ArtistGap)) continue;
                    if (ViolatesGenreWindow(candidate.Track, state.Picked, options)) continue;
                    if (ViolatesEnergyJump(candidate.Track, state.Picked, options.MaxEnergyJump)) continue;

                    next.Add(state.Add(candidate));
                    if (++added >= ExpansionsPerState) break;
                }
            }

            if (next.Count == 0) return null;
            beams = next
                .OrderByDescending(s => s.Score)
                .ThenBy(s => s.OrderKey, StringComparer.Ordinal)
                .Take(BeamWidth)
                .ToList();
        }

        var best = beams.OrderByDescending(s => s.Score).ThenBy(s => s.OrderKey, StringComparer.Ordinal).First();
        return best.Picked.ToList();
    }

    private List<Picked> Greedy(IReadOnlyList<Scored> scored, MixOptions options)
    {
        var picked = new List<Picked>(Math.Min(options.Count, scored.Count));
        var used = new HashSet<string>(StringComparer.Ordinal);

        while (picked.Count < options.Count && picked.Count < scored.Count)
        {
            var next = FindNext(scored, used, picked, options, allowEnergy: true, allowGenre: true, allowArtist: true)
                       ?? FindNext(scored, used, picked, options, allowEnergy: true, allowGenre: false, allowArtist: true)
                       ?? FindNext(scored, used, picked, options, allowEnergy: true, allowGenre: true, allowArtist: false)
                       ?? FindNext(scored, used, picked, options, allowEnergy: false, allowGenre: true, allowArtist: true)
                       ?? FindNext(scored, used, picked, options, allowEnergy: false, allowGenre: false, allowArtist: true)
                       ?? FindNext(scored, used, picked, options, allowEnergy: false, allowGenre: false, allowArtist: false);

            if (next is null) break;

            used.Add(next.Track.Key);
            picked.Add(new Picked(next.Track, next.Score, ""));
        }

        return picked;
    }

    private Scored? FindNext(
        IReadOnlyList<Scored> scored,
        HashSet<string> used,
        List<Picked> picked,
        MixOptions options,
        bool allowEnergy,
        bool allowGenre,
        bool allowArtist)
    {
        foreach (var candidate in scored)
        {
            if (used.Contains(candidate.Track.Key)) continue;

            if (allowArtist && ViolatesArtistGap(candidate.Track, picked, options.ArtistGap)) continue;
            if (allowGenre && ViolatesGenreWindow(candidate.Track, picked, options)) continue;
            if (allowEnergy && ViolatesEnergyJump(candidate.Track, picked, options.MaxEnergyJump)) continue;

            return candidate;
        }

        return null;
    }

    private static bool ViolatesArtistGap(Track track, List<Picked> picked, int gap)
    {
        if (gap <= 1 || picked.Count == 0) return false;
        var from = Math.Max(0, picked.Count - (gap - 1));
        for (var i = from; i < picked.Count; i++)
            if (string.Equals(picked[i].Track.Artist, track.Artist, StringComparison.OrdinalIgnoreCase))
                return true;
        return false;
    }

    private static bool ViolatesGenreWindow(Track track, List<Picked> picked, MixOptions options)
    {
        if (options.GenreWindow <= 1 || options.MaxSameGenreInWindow <= 0 || string.IsNullOrWhiteSpace(track.Genre))
            return false;

        var window = Math.Max(0, options.GenreWindow - 1);
        var from = Math.Max(0, picked.Count - window);
        var same = 0;
        for (var i = from; i < picked.Count; i++)
            if (string.Equals(picked[i].Track.Genre, track.Genre, StringComparison.OrdinalIgnoreCase))
                same++;

        return same >= options.MaxSameGenreInWindow;
    }

    private static bool ViolatesEnergyJump(Track track, List<Picked> picked, double maxJump)
    {
        if (picked.Count == 0) return false;
        var previous = picked[^1].Track.Energy;
        var current = track.Energy;
        if (previous is null || current is null) return false;
        return Math.Abs(current.Value - previous.Value) > maxJump + 1e-9;
    }

    private double Score(
        Track track,
        IReadOnlyDictionary<string, TrackStats> stats,
        Profile profile,
        MixOptions options,
        DateTimeOffset now)
    {
        stats.TryGetValue(track.Key, out var stat);
        stat ??= TrackStats.Empty;

        var affinity = stat.Likes * _weights.LikeBoost
                       + stat.Completes * _weights.CompleteBoost
                       + stat.Plays * _weights.PlayBoost
                       - stat.Skips * _weights.SkipPenalty
                       - Math.Max(0, stat.Skips - 1) * _weights.RepeatSkipPenalty;

        var familiarity = stat.Likes > 0 ? 1.0
            : stat.Completes > 0 ? 0.75
            : stat.Plays > 0 ? 0.4
            : 0.0;

        var novelty = _weights.NoveltyBoost * options.Novelty * (1 - familiarity);

        var similarity = 0.0;
        if (profile.LikedKeys.Contains(track.Key) is false)
        {
            if (track.Genre is not null && profile.Genres.Contains(track.Genre)) similarity += _weights.SimilarityGenre;
            if (profile.Artists.Contains(track.Artist)) similarity += _weights.SimilarityArtist;
            if (track.Year is not null && profile.Year is not null && Math.Abs(track.Year.Value - profile.Year.Value) <= 3)
                similarity += _weights.SimilarityYear;
            if (track.Energy is not null && profile.Energy is not null && Math.Abs(track.Energy.Value - profile.Energy.Value) <= 0.15)
                similarity += 0.1;
        }

        var cooccurrence = 0.0;
        if (profile.LikedKeys.Contains(track.Key) is false)
        {
            if (profile.Artists.Contains(track.Artist)) cooccurrence += _weights.Cooccurrence;
            if (track.Genre is not null && profile.Genres.Contains(track.Genre)) cooccurrence += _weights.Cooccurrence * 0.33;
        }

        var recency = 0.0;
        if (stat.LastPlayedAt is not null)
        {
            var hours = Math.Max(0, (now - stat.LastPlayedAt.Value).TotalHours);
            recency = -_weights.Cooccurrence * Math.Exp(-hours / 6.0);
        }

        var familiarBoost = _weights.FamiliarBoost * familiarity;

        return affinity + novelty + similarity + cooccurrence + recency + familiarBoost;
    }

    private static string Reason(
        Track track,
        IReadOnlyDictionary<string, TrackStats> stats,
        Profile profile,
        MixOptions options)
    {
        if (stats.TryGetValue(track.Key, out var stat))
        {
            if (stat.Likes > 0) return "Вы лайкали этот трек";
            if (stat.Skips >= 2) return "Реже в миксе — вы его пропускали";
            if (stat.Completes > 0) return "Вы дослушивали его раньше";
        }

        if (profile.Artists.Contains(track.Artist) && !profile.LikedKeys.Contains(track.Key))
            return "Похоже на любимого исполнителя";
        if (track.Genre is not null && profile.Genres.Contains(track.Genre))
            return "Продолжение вашего жанра";

        if (options.Novelty >= 0.5) return "Новое для вас";
        return "Разнообразие в миксе";
    }

    private static Dictionary<string, TrackStats> Aggregate(IReadOnlyList<PlaybackEvent> history)
    {
        var result = new Dictionary<string, TrackStats>(StringComparer.Ordinal);
        foreach (var group in history.GroupBy(e => e.TrackKey))
        {
            var plays = group.Count(e => e.Type == PlaybackEventType.Play);
            var completes = group.Count(e => e.Type == PlaybackEventType.Complete);
            var skips = group.Count(e => e.Type == PlaybackEventType.Skip);
            var likes = group.Count(e => e.Type == PlaybackEventType.Like)
                        - group.Count(e => e.Type == PlaybackEventType.Unlike);
            var last = group.Where(e => e.Type is PlaybackEventType.Play or PlaybackEventType.Complete or PlaybackEventType.Skip)
                .Select(e => (DateTimeOffset?)e.AtUtc)
                .Max();
            result[group.Key] = new TrackStats(
                plays,
                completes,
                skips,
                Math.Max(0, likes),
                last,
                plays == 0 ? 0 : Math.Min(1, completes / (double)plays));
        }

        return result;
    }

    private sealed record Profile(
        HashSet<string> LikedKeys,
        HashSet<string> Artists,
        HashSet<string> Genres,
        int? Year,
        double? Energy);

    private static Profile BuildProfile(IReadOnlyList<Track> candidates, IReadOnlyDictionary<string, TrackStats> stats)
    {
        var likedKeys = new HashSet<string>(StringComparer.Ordinal);
        var artists = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var genres = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var years = new List<int>();
        var energies = new List<double>();

        foreach (var track in candidates)
        {
            if (!stats.TryGetValue(track.Key, out var stat)) continue;
            if (stat.Likes <= 0 && stat.Completes <= 0) continue;

            likedKeys.Add(track.Key);
            if (!string.IsNullOrWhiteSpace(track.Artist)) artists.Add(track.Artist);
            if (!string.IsNullOrWhiteSpace(track.Genre)) genres.Add(track.Genre);
            if (track.Year is not null) years.Add(track.Year.Value);
            if (track.Energy is not null) energies.Add(track.Energy.Value);
        }

        return new Profile(
            likedKeys,
            artists,
            genres,
            years.Count == 0 ? null : (int?)years.Average(),
            energies.Count == 0 ? null : energies.Average());
    }

    private sealed record Scored(Track Track, int Order, double Score);
    private sealed record Picked(Track Track, double Score, string Reason)
    {
        public Picked WithReason(string reason) => this with { Reason = reason };
    }

    private sealed class BeamState
    {
        public static BeamState Empty { get; } = new([], [], 0, "");

        private BeamState(HashSet<string> used, List<Picked> picked, double score, string orderKey)
        {
            Used = used;
            Picked = picked;
            Score = score;
            OrderKey = orderKey;
        }

        public HashSet<string> Used { get; }
        public List<Picked> Picked { get; }
        public double Score { get; }
        public string OrderKey { get; }

        public BeamState Add(Scored candidate)
        {
            var used = new HashSet<string>(Used, StringComparer.Ordinal) { candidate.Track.Key };
            var picked = new List<Picked>(Picked.Count + 1);
            picked.AddRange(Picked);
            picked.Add(new Picked(candidate.Track, candidate.Score, ""));
            return new BeamState(used, picked, Score + candidate.Score, OrderKey + candidate.Track.Key + "|");
        }
    }
}
