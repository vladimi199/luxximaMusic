namespace VkMusic.Core.Storage;

/// <summary>Каталоги данных приложения. Портативный режим задаётся явно хостом.</summary>
public sealed class DataPaths
{
    public DataPaths(string root)
    {
        Root = Path.GetFullPath(root);
        Cache = Path.Combine(Root, "cache");
        Logs = Path.Combine(Root, "logs");
        Directory.CreateDirectory(Root);
        Directory.CreateDirectory(Cache);
        Directory.CreateDirectory(Logs);
    }

    public string Root { get; }
    public string Cache { get; }
    public string Logs { get; }
    public string SettingsFile => Path.Combine(Root, "settings.json");
    public string LayoutsFile => Path.Combine(Root, "layouts.json");
    public string HistoryFile => Path.Combine(Root, "history.json");
    public string SessionFile => Path.Combine(Root, "session.dat");
    public string TokenFile => Path.Combine(Root, ".app-token");

    public static string ResolveRoot()
    {
        var env = Environment.GetEnvironmentVariable("VKMUSIC_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(env)) return env;
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "VKMusicDesktop");
    }
}
