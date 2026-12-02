using VkMusic.Core.Models;

namespace VkMusic.Core.Storage;

public sealed class SettingsStore
{
    private readonly JsonFileStore<AppSettings> _store;

    public SettingsStore(string filePath)
    {
        _store = new JsonFileStore<AppSettings>(filePath);
    }

    public AppSettings Current { get; private set; } = new();

    public AppSettings Load()
    {
        Current = _store.Load().Normalize();
        return Current;
    }

    public void Save(AppSettings settings)
    {
        Current = settings.Normalize();
        _store.Save(Current);
    }

    public AppSettings Reset()
    {
        Current = new AppSettings().Normalize();
        _store.Save(Current);
        return Current;
    }
}
