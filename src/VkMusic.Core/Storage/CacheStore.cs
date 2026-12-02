using VkMusic.Core.Models;

namespace VkMusic.Core.Storage;

/// <summary>Файловый кэш аудио с индексом и вытеснением по LRU.</summary>
public sealed class CacheStore
{
    private readonly string _directory;
    private readonly JsonFileStore<Dictionary<string, CachedTrack>> _indexStore;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly object _sync = new();
    private Dictionary<string, CachedTrack>? _index;

    public CacheStore(string directory, long limitBytes)
    {
        _directory = Path.GetFullPath(directory);
        Directory.CreateDirectory(_directory);
        LimitBytes = limitBytes;
        _indexStore = new JsonFileStore<Dictionary<string, CachedTrack>>(Path.Combine(_directory, "index.json"));
    }

    public long LimitBytes { get; set; }

    public long SizeBytes
    {
        get
        {
            lock (_sync)
            {
                return LoadIndex().Values.Sum(c => c.SizeBytes);
            }
        }
    }

    public int Count
    {
        get
        {
            lock (_sync)
            {
                return LoadIndex().Count;
            }
        }
    }

    public bool Contains(string key)
    {
        lock (_sync)
        {
            return LoadIndex().ContainsKey(key) && File.Exists(PathFor(key));
        }
    }

    public string? GetPath(string key)
    {
        lock (_sync)
        {
            var index = LoadIndex();
            if (!index.TryGetValue(key, out var entry)) return null;
            var path = Path.Combine(_directory, entry.FileName);
            if (!File.Exists(path)) return null;
            entry.LastAccessUtc = DateTimeOffset.UtcNow;
            _indexStore.Save(index);
            return path;
        }
    }

    public string Save(string key, Stream content)
    {
        _gate.Wait();
        try
        {
            var path = Write(key, content);
            return path;
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<string> SaveAsync(string key, Stream content, CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            return await WriteAsync(key, content, ct).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Remove(string key)
    {
        lock (_sync)
        {
            var index = LoadIndex();
            if (index.Remove(key)) _indexStore.Save(index);
            var path = PathFor(key);
            if (File.Exists(path)) File.Delete(path);
        }
    }

    public IReadOnlyList<CachedTrack> List()
    {
        lock (_sync)
        {
            return LoadIndex().Values.OrderByDescending(c => c.LastAccessUtc).ToList();
        }
    }

    public int EnforceLimit()
    {
        lock (_sync)
        {
            var index = LoadIndex();
            var total = index.Values.Sum(c => c.SizeBytes);
            if (total <= LimitBytes) return 0;

            var removed = 0;
            foreach (var entry in index.Values.OrderBy(c => c.LastAccessUtc).ToList())
            {
                if (total <= LimitBytes) break;
                var path = Path.Combine(_directory, entry.FileName);
                try
                {
                    if (File.Exists(path)) File.Delete(path);
                }
                catch
                {
                    // файл занят — пропускаем, попробуем при следующей уборке
                    continue;
                }

                index.Remove(entry.Key);
                total -= entry.SizeBytes;
                removed++;
            }

            _indexStore.Save(index);
            return removed;
        }
    }

    private string Write(string key, Stream content)
    {
        lock (_sync)
        {
            var fileName = FileNameForKey(key);
            var path = Path.Combine(_directory, fileName);
            var tmp = path + ".tmp";
            using (var target = File.Create(tmp))
            {
                content.CopyTo(target);
            }

            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);

            var info = new FileInfo(path);
            var index = LoadIndex();
            index[key] = new CachedTrack
            {
                Key = key,
                FileName = fileName,
                SizeBytes = info.Length,
                LastAccessUtc = DateTimeOffset.UtcNow
            };
            _indexStore.Save(index);
            return path;
        }
    }

    private async Task<string> WriteAsync(string key, Stream content, CancellationToken ct)
    {
        var fileName = FileNameForKey(key);
        var path = Path.Combine(_directory, fileName);
        var tmp = path + ".tmp";
        await using (var target = File.Create(tmp))
        {
            await content.CopyToAsync(target, ct).ConfigureAwait(false);
        }

        lock (_sync)
        {
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);

            var info = new FileInfo(path);
            var index = LoadIndex();
            index[key] = new CachedTrack
            {
                Key = key,
                FileName = fileName,
                SizeBytes = info.Length,
                LastAccessUtc = DateTimeOffset.UtcNow
            };
            _indexStore.Save(index);
        }

        return path;
    }

    private string PathFor(string key) => Path.Combine(_directory, FileNameForKey(key));

    private static string FileNameForKey(string key)
    {
        var safe = new string(key.Select(c => char.IsLetterOrDigit(c) || c is '_' or '-' ? c : '_').ToArray());
        return safe + ".bin";
    }

    private Dictionary<string, CachedTrack> LoadIndex()
    {
        _index ??= _indexStore.Load();
        return _index;
    }
}
