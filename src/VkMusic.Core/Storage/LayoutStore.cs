namespace VkMusic.Core.Storage;

/// <summary>Именованные раскладки доков (JSON-строки, валидация на клиенте).</summary>
public sealed class LayoutStore
{
    private readonly JsonFileStore<Dictionary<string, string>> _store;
    private readonly object _sync = new();
    private Dictionary<string, string>? _layouts;

    public LayoutStore(string filePath)
    {
        _store = new JsonFileStore<Dictionary<string, string>>(filePath);
    }

    public IReadOnlyList<string> Names
    {
        get
        {
            lock (_sync) return Load().Keys.OrderBy(k => k, StringComparer.CurrentCultureIgnoreCase).ToList();
        }
    }

    public string? Get(string name)
    {
        lock (_sync) return Load().TryGetValue(name, out var json) ? json : null;
    }

    public void Save(string name, string json)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException("Имя раскладки обязательно", nameof(name));
        lock (_sync)
        {
            var layouts = Load();
            layouts[name.Trim()] = json ?? "{}";
            _store.Save(layouts);
        }
    }

    public void Delete(string name)
    {
        lock (_sync)
        {
            var layouts = Load();
            if (layouts.Remove(name)) _store.Save(layouts);
        }
    }

    private Dictionary<string, string> Load()
    {
        _layouts ??= _store.Load();
        return _layouts;
    }
}
