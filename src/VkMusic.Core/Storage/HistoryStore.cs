using VkMusic.Core.Models;

namespace VkMusic.Core.Storage;

/// <summary>История прослушиваний с ограничением размера.</summary>
public sealed class HistoryStore
{
    private readonly JsonFileStore<List<PlaybackEvent>> _store;
    private readonly object _sync = new();
    private List<PlaybackEvent>? _events;

    public HistoryStore(string filePath, int maxEvents = 5000)
    {
        MaxEvents = maxEvents;
        _store = new JsonFileStore<List<PlaybackEvent>>(filePath);
    }

    public int MaxEvents { get; }
    public IReadOnlyList<PlaybackEvent> Events => Load();

    public void Add(PlaybackEvent evt)
    {
        lock (_sync)
        {
            var events = Load();
            events.Add(evt);
            if (events.Count > MaxEvents)
                events.RemoveRange(0, events.Count - MaxEvents);
            _store.Save(events);
        }
    }

    public IReadOnlyDictionary<string, TrackStats> BuildStats()
    {
        var result = new Dictionary<string, TrackStats>(StringComparer.Ordinal);
        foreach (var group in Load().GroupBy(e => e.TrackKey))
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

    public IReadOnlyList<PlaybackEvent> Recent(int count)
    {
        if (count <= 0) return [];
        return Load().OrderByDescending(e => e.AtUtc).Take(count).ToList();
    }

    public void Clear()
    {
        lock (_sync)
        {
            _events = [];
            _store.Save(_events);
        }
    }

    private List<PlaybackEvent> Load()
    {
        lock (_sync)
        {
            _events ??= _store.Load().OrderBy(e => e.AtUtc).ToList();
            return _events;
        }
    }
}
