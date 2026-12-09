using System.IO;
using System.Windows;
using System.Windows.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using VkMusic.Core.Storage;
using VkMusic.Server;
using MessageBox = System.Windows.MessageBox;

namespace VkMusic.Desktop;

public partial class App : System.Windows.Application
{
    private Mutex? _mutex;
    private bool _ownsMutex;
    private WebApplication? _server;
    private MainWindow? _window;

    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _mutex = new Mutex(true, @"Local\VkMusicDesktop.SingleInstance", out var createdNew);
        _ownsMutex = createdNew;
        if (!createdNew)
        {
            MessageBox.Show("VK Music Desktop уже запущен. Окно можно открыть из области уведомлений.",
                "VK Music Desktop", MessageBoxButton.OK, MessageBoxImage.Information);
            Shutdown();
            return;
        }

        DispatcherUnhandledException += OnDispatcherUnhandledException;

        try
        {
            await StartAsync();
        }
        catch (Exception ex)
        {
            MessageBox.Show("Не удалось запустить VK Music Desktop:\n\n" + ex,
                "VK Music Desktop", MessageBoxButton.OK, MessageBoxImage.Error);
            Shutdown();
        }
    }

    private async Task StartAsync()
    {
        var root = DataPaths.ResolveRoot();
        var paths = new DataPaths(root);
        Directory.CreateDirectory(paths.Root);

        var settings = new SettingsStore(paths.SettingsFile).Load();
        var webRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot");

        _server = ServerHost.Build(
            Array.Empty<string>(),
            dataDir: paths.Root,
            webRoot: webRoot,
            url: "http://127.0.0.1:0");

        var state = _server.Services.GetRequiredService<AppState>();
        await _server.StartAsync();

        var address = ResolveAddress(_server);
        _window = new MainWindow(address, state.AppToken, settings);
        this.MainWindow = _window;
        _window.Show();

        if (settings.StartMinimized)
        {
            await Task.Delay(1200);
            _window.HideToTray(silent: true);
        }
    }

    private static string ResolveAddress(WebApplication app)
    {
        var addresses = app.Services.GetRequiredService<IServer>()
            .Features.Get<IServerAddressesFeature>()?.Addresses;
        var address = addresses?.FirstOrDefault(a => a.StartsWith("http://127.0.0.1", StringComparison.OrdinalIgnoreCase))
                      ?? addresses?.FirstOrDefault(a => a.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
                      ?? "http://127.0.0.1:5099";

        return address
            .Replace("0.0.0.0", "127.0.0.1", StringComparison.Ordinal)
            .Replace("[::]", "127.0.0.1", StringComparison.Ordinal)
            .TrimEnd('/');
    }

    private void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
    {
        MessageBox.Show("Непредвиденная ошибка:\n\n" + e.Exception.Message,
            "VK Music Desktop", MessageBoxButton.OK, MessageBoxImage.Error);
        e.Handled = true;
    }

    protected override void OnExit(ExitEventArgs e)
    {
        try
        {
            if (_server is not null)
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                _server.StopAsync(timeout.Token).GetAwaiter().GetResult();
                _server.DisposeAsync().AsTask().GetAwaiter().GetResult();
            }
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine("Server shutdown failed: " + ex);
        }

        if (_ownsMutex)
        {
            try { _mutex?.ReleaseMutex(); }
            catch (ApplicationException) { }
        }

        _mutex?.Dispose();
        base.OnExit(e);
    }
}
