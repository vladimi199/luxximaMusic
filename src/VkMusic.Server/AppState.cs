using System.Net;
using VkMusic.Core.Accounts;
using VkMusic.Core.Auth;
using VkMusic.Core.Catalog;
using VkMusic.Core.Demo;
using VkMusic.Core.Mix;
using VkMusic.Core.Models;
using VkMusic.Core.Storage;
using VkMusic.Core.Vk;

namespace VkMusic.Server;

/// <summary>Состояние in-process сервера: сессия, хранилища, VK-клиент.</summary>
public sealed class AppState
{
    private readonly object _sync = new();
    private AuthSession? _session;

    public AppState(string dataDir, string appToken, bool demoOnly = false)
    {
        Paths = new DataPaths(dataDir);
        AppToken = appToken;
        DemoOnly = demoOnly;
        Settings = new SettingsStore(Paths.SettingsFile);
        Settings.Load();
        History = new HistoryStore(Paths.HistoryFile);
        Cache = new CacheStore(Paths.Cache, Settings.Current.CacheLimitMb * 1024L * 1024L);
        Layouts = new LayoutStore(Paths.LayoutsFile);
        Vault = new TokenVault(Paths.Root);
        Options = new VkOptions();
        Http = new HttpClient(new SocketsHttpHandler
        {
            AutomaticDecompression = DecompressionMethods.All,
            ConnectTimeout = TimeSpan.FromSeconds(12)
        })
        {
            Timeout = TimeSpan.FromSeconds(40),
            DefaultRequestHeaders = { { "User-Agent", Options.UserAgent } }
        };
        Auth = new VkAuthService(Http, Options);
        Mix = new MixEngine();
        Accounts = new AccountStore(Paths.DatabaseFile);
        Ia = new InternetArchiveCatalog(Http);
        Covers = new CoverArtService(Http, Paths.Cache);
        _session = Vault.Load();
        if (_session is not null && _session.IsDemo) _session = null;
    }

    public DataPaths Paths { get; }
    public string AppToken { get; }
    public bool DemoOnly { get; }
    public SettingsStore Settings { get; }
    public HistoryStore History { get; }
    public CacheStore Cache { get; }
    public LayoutStore Layouts { get; }
    public TokenVault Vault { get; }
    public VkOptions Options { get; }
    public HttpClient Http { get; }
    public VkAuthService Auth { get; }
    public MixEngine Mix { get; }
    public AccountStore Accounts { get; }
    public InternetArchiveCatalog Ia { get; }
    public CoverArtService Covers { get; }
    public List<Playlist> DemoPlaylists { get; } = DemoCatalog.CreatePlaylists();

    public AuthSession? Session
    {
        get { lock (_sync) return _session; }
    }

    public bool SignedIn => Session is not null;

    public AuthInfo Info
    {
        get
        {
            var session = Session;
            return new AuthInfo
            {
                Authenticated = session is not null,
                Demo = session?.IsDemo ?? false,
                User = session?.User,
                AudioAvailable = session?.AudioAvailable ?? false,
                Provider = session?.Provider ?? AuthProvider.Demo,
                Warning = session?.Warning,
                ExpiresAt = session?.ExpiresAt
            };
        }
    }

    public void SetSession(AuthSession session)
    {
        lock (_sync)
        {
            _session = session;
            if (session.IsDemo)
                Vault.Clear();
            else
                Vault.Save(session);
        }
    }

    public void Logout()
    {
        lock (_sync)
        {
            _session = null;
            Vault.Clear();
        }
    }

    public VkApiClient Client(AuthSession session) => new(Http, session.AccessToken, Options);

    public void ApplySettings(AppSettings settings)
    {
        Settings.Save(settings);
        Cache.LimitBytes = settings.CacheLimitMb * 1024L * 1024L;
        Cache.EnforceLimit();
    }
}
