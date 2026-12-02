using System.Text.Json;
using System.Text.Json.Serialization;

namespace VkMusic.Core.Storage;

/// <summary>Потокобезопасное JSON-хранилище с атомарной записью.</summary>
public sealed class JsonFileStore<T> where T : class, new()
{
    private static readonly JsonSerializerOptions Options = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter() }
    };

    private readonly object _sync = new();
    private readonly string _path;
    private T? _cached;
    private bool _loaded;

    public JsonFileStore(string path)
    {
        _path = System.IO.Path.GetFullPath(path);
        var dir = System.IO.Path.GetDirectoryName(_path);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
    }

    public string Path => _path;
    public bool Exists => File.Exists(_path);

    public T Load()
    {
        lock (_sync)
        {
            if (_loaded && _cached is not null) return _cached;
            _loaded = true;
            if (!File.Exists(_path))
            {
                _cached = new T();
                return _cached;
            }

            try
            {
                var json = File.ReadAllText(_path);
                _cached = JsonSerializer.Deserialize<T>(json, Options) ?? new T();
            }
            catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
            {
                TryBackupCorrupt();
                _cached = new T();
            }

            return _cached;
        }
    }

    public void Save(T value)
    {
        lock (_sync)
        {
            var dir = System.IO.Path.GetDirectoryName(_path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var tmp = _path + ".tmp";
            var json = JsonSerializer.Serialize(value, Options);
            File.WriteAllText(tmp, json);
            File.Move(tmp, _path, overwrite: true);
            _cached = value;
            _loaded = true;
        }
    }

    public void Invalidate()
    {
        lock (_sync)
        {
            _loaded = false;
            _cached = null;
        }
    }

    private void TryBackupCorrupt()
    {
        try
        {
            var backup = _path + ".corrupt-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss");
            File.Move(_path, backup, overwrite: true);
        }
        catch
        {
            // повреждённый файл не должен валить приложение
        }
    }
}
