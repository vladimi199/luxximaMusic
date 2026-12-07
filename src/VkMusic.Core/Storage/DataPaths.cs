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
    public string DatabaseFile => Path.Combine(Root, "vkmusic.db");

    public static string ResolveRoot()
    {
        var env = Environment.GetEnvironmentVariable("VKMUSIC_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(env)) return env;

        var local = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "VKMusicDesktop");
        if (IsWritable(local)) return local;

        // Песочницы и ограниченные профили: пробуем профиль пользователя, затем папку приложения.
        var profile = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            "VKMusicDesktop");
        if (IsWritable(profile)) return profile;

        var portable = Path.Combine(AppContext.BaseDirectory, "data");
        if (IsWritable(portable)) return portable;

        return Path.Combine(Path.GetTempPath(), "VKMusicDesktop");
    }

    private static bool IsWritable(string path)
    {
        try
        {
            Directory.CreateDirectory(path);
            var probe = Path.Combine(path, ".write-test");
            File.WriteAllText(probe, string.Empty);
            File.Delete(probe);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }
}
