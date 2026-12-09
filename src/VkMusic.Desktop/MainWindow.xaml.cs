using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using VkMusic.Core.Models;
using VkMusic.Core.Storage;
using Color = System.Drawing.Color;
using Forms = System.Windows.Forms;
using MessageBox = System.Windows.MessageBox;
using Application = System.Windows.Application;
using WpfBrushes = System.Windows.Media.Brushes;
using WpfColor = System.Windows.Media.Color;

namespace VkMusic.Desktop;

public partial class MainWindow : Window
{
    private const int HotkeyToggle = 1;
    private const int HotkeyNext = 2;
    private const int HotkeyPrev = 3;

    private readonly string _baseUrl;
    private readonly string _appToken;
    private double _windowOpacity;
    private string _blurMode;
    private string _tintColor;
    private string _theme;
    private bool _allowClose;
    private bool _webReady;
    private bool _trayHintShown;
    private HwndSource? _source;
    private IntPtr _handle;
    private Forms.NotifyIcon? _tray;
    private System.Drawing.Icon? _trayIcon;
    private OAuthWindow? _oauth;

    public MainWindow(string baseUrl, string appToken, AppSettings? initialSettings = null)
    {
        _baseUrl = baseUrl.TrimEnd('/');
        _appToken = appToken;
        var s = initialSettings ?? new AppSettings().Normalize();
        _windowOpacity = Math.Clamp(s.WindowOpacity, 0.20, 1.0);
        _blurMode = s.BlurMode.ToString().ToLowerInvariant();
        _tintColor = s.TintColor;
        _theme = s.Theme;

        InitializeComponent();
        Topmost = s.AlwaysOnTop;

        SourceInitialized += OnSourceInitialized;
        Loaded += OnLoaded;
        Closing += OnClosing;
        Closed += OnClosed;
        StateChanged += OnWindowStateChanged;
    }

    private void OnWindowStateChanged(object? sender, EventArgs e)
    {
        // При обычном окне оставляем 6px рамку вокруг WebView2, чтобы края окна
        // свободно растягивались мышью; на весь экран убираем отступ.
        RootFrame.Padding = WindowState == WindowState.Maximized
            ? new Thickness(0)
            : new Thickness(6);
    }

    public void HideToTray(bool silent = false)
    {
        Hide();
        if (!silent && !_trayHintShown && _tray is not null)
        {
            _trayHintShown = true;
            _tray.ShowBalloonTip(2500, "VK Music Desktop",
                "Приложение продолжает играть в фоне. Двойной клик по значку вернёт окно.", Forms.ToolTipIcon.Info);
        }
    }

    public void RestoreFromTray()
    {
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        Topmost = true;
        Topmost = false;
        Web.Focus();
    }

    private void OnSourceInitialized(object? sender, EventArgs e)
    {
        _handle = new WindowInteropHelper(this).Handle;
        Native.RoundCorners(_handle);
        Native.ExtendGlassFrame(_handle);

        _source = HwndSource.FromHwnd(_handle);
        _source?.AddHook(WndProc);

        Native.RegisterHotKey(_handle, HotkeyToggle, Native.ModControl | Native.ModAlt | Native.ModNoRepeat, 0x20);
        Native.RegisterHotKey(_handle, HotkeyNext, Native.ModControl | Native.ModAlt | Native.ModNoRepeat, 0x27);
        Native.RegisterHotKey(_handle, HotkeyPrev, Native.ModControl | Native.ModAlt | Native.ModNoRepeat, 0x25);

        ApplyAppearance(_windowOpacity, _blurMode, _tintColor, _theme);
    }

    private void ApplyAppearance(double opacity, string? blurMode, string? tintColor, string? theme)
    {
        _windowOpacity = Math.Clamp(opacity, 0.20, 1.0);
        if (!string.IsNullOrWhiteSpace(blurMode)) _blurMode = blurMode.Trim().ToLowerInvariant();
        if (!string.IsNullOrWhiteSpace(tintColor)) _tintColor = tintColor.Trim();
        if (!string.IsNullOrWhiteSpace(theme)) _theme = theme.Trim().ToLowerInvariant();

        // Текст и элементы интерфейса всегда остаются 100% чёткими —
        // прозрачность управляет только матовым фоном/подложкой окна.
        Opacity = 1.0;

        if (_handle == IntPtr.Zero) return;

        var isLight = _theme is "light" or "frost" or "paper";
        Native.UseImmersiveDarkMode(_handle, dark: !isLight);

        var (r, g, b) = ResolveThemeTint(_theme, _tintColor);

        if (_blurMode == "off" || _windowOpacity >= 0.995)
        {
            Native.DisableAcrylic(_handle);
            Native.SetBackdrop(_handle, 1);
            Background = new SolidColorBrush(WpfColor.FromRgb(r, g, b));
            return;
        }

        Background = WpfBrushes.Transparent;

        switch (_blurMode)
        {
            case "blur":
                Native.SetBackdrop(_handle, 1);
                Native.EnableBlurBehind(_handle);
                break;
            case "mica":
                Native.DisableAcrylic(_handle);
                Native.SetBackdrop(_handle, 2);
                break;
            default:
                Native.SetBackdrop(_handle, 1);
                // Матовое стекло с видимым просветом: при 20% альфа минимальна (~24), при 95% плотная (~220).
                var alpha = (byte)Math.Clamp((int)Math.Round((_windowOpacity - 0.12) * 235), 22, 230);
                Native.EnableAcrylic(_handle, alpha, r, g, b);
                break;
        }
    }

    private static (byte R, byte G, byte B) ResolveThemeTint(string theme, string? tintColor)
    {
        return theme switch
        {
            "light" or "frost" or "paper" => (0xF5, 0xF5, 0xF7),
            _ => ParseHex(tintColor, (0x0A, 0x0A, 0x0C))
        };
    }

    private static (byte R, byte G, byte B) ParseHex(string? hex, (byte, byte, byte) fallback)
    {
        if (string.IsNullOrWhiteSpace(hex)) return fallback;
        var v = hex.Trim().TrimStart('#');
        if (v.Length != 6) return fallback;
        try
        {
            return (
                Convert.ToByte(v[..2], 16),
                Convert.ToByte(v[2..4], 16),
                Convert.ToByte(v[4..6], 16));
        }
        catch
        {
            return fallback;
        }
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        // Клик по неактивному окну должен активировать его и сразу доходить до WebView2,
        // иначе первый клик «съедается» активацией.
        if (msg == 0x0021) // WM_MOUSEACTIVATE
        {
            handled = true;
            return new IntPtr(1); // MA_ACTIVATE
        }

        if (msg == Native.WmHotkey)
        {
            switch (wParam.ToInt32())
            {
                case HotkeyToggle: SendCommand("toggle"); break;
                case HotkeyNext: SendCommand("next"); break;
                case HotkeyPrev: SendCommand("prev"); break;
            }

            handled = true;
        }

        return IntPtr.Zero;
    }

    private void SendCommand(string command)
    {
        if (!_webReady) return;
        _ = Web.CoreWebView2?.ExecuteScriptAsync(
            $"window.dispatchEvent(new CustomEvent('vkm-command', {{ detail: '{command}' }}));");
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        Loaded -= OnLoaded;
        CreateTray();
        await InitializeWebViewAsync();
    }

    private void CreateTray()
    {
        try
        {
            using var bitmap = new Bitmap(32, 32);
            using (var graphics = Graphics.FromImage(bitmap))
            {
                graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                using var gradient = new System.Drawing.Drawing2D.LinearGradientBrush(
                    new Rectangle(0, 0, 32, 32),
                    Color.FromArgb(139, 92, 246),
                    Color.FromArgb(34, 211, 238),
                    45f);
                graphics.FillEllipse(gradient, 2, 2, 28, 28);
                using var hole = new SolidBrush(Color.FromArgb(12, 16, 28));
                graphics.FillEllipse(hole, 11, 11, 10, 10);
                using var ring = new System.Drawing.Pen(Color.FromArgb(200, 255, 255, 255), 1.2f);
                graphics.DrawEllipse(ring, 8, 8, 16, 16);
            }

            var handle = bitmap.GetHicon();
            using (var temporary = System.Drawing.Icon.FromHandle(handle))
            {
                _trayIcon = (System.Drawing.Icon)temporary.Clone();
            }

            Native.DestroyIcon(handle);

            var menu = new Forms.ContextMenuStrip();
            menu.Items.Add("Открыть", null, (_, _) => RestoreFromTray());
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add("Играть / пауза", null, (_, _) => SendCommand("toggle"));
            menu.Items.Add("Следующий трек", null, (_, _) => SendCommand("next"));
            menu.Items.Add("Предыдущий трек", null, (_, _) => SendCommand("prev"));
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add("Выход", null, (_, _) => ExitApplication());

            _tray = new Forms.NotifyIcon
            {
                Text = "VK Music Desktop",
                Icon = _trayIcon,
                Visible = true,
                ContextMenuStrip = menu
            };
            _tray.DoubleClick += (_, _) => RestoreFromTray();
        }
        catch (Exception ex)
        {
            Debug.WriteLine("Tray init failed: " + ex);
        }
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            var dataDir = Path.Combine(DataPaths.ResolveRoot(), "WebView2");
            Directory.CreateDirectory(dataDir);
            var environment = await CoreWebView2Environment.CreateAsync(null, dataDir);
            await Web.EnsureCoreWebView2Async(environment);

            Web.DefaultBackgroundColor = Color.Transparent;

            var core = Web.CoreWebView2;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;

            core.NavigationStarting += OnNavigationStarting;
            core.NewWindowRequested += OnNewWindowRequested;
            core.WebMessageReceived += OnWebMessageReceived;
            core.ProcessFailed += (_, args) =>
                Debug.WriteLine($"WebView2 process failed: {args.ProcessFailedKind}");

            _webReady = true;
            core.Navigate($"{_baseUrl}/?k={Uri.EscapeDataString(_appToken)}");
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(this,
                "Не установлен компонент Microsoft Edge WebView2 Runtime.\n\n" +
                "Установите его с https://developer.microsoft.com/microsoft-edge/webview2/ и запустите приложение снова.",
                "VK Music Desktop", MessageBoxButton.OK, MessageBoxImage.Error);
            Application.Current.Shutdown();
        }
        catch (Exception ex)
        {
            MessageBox.Show(this,
                "Не удалось запустить встроенный интерфейс:\n" + ex.Message,
                "VK Music Desktop", MessageBoxButton.OK, MessageBoxImage.Error);
            Application.Current.Shutdown();
        }
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(e.Uri)) return;
        if (e.Uri.StartsWith(_baseUrl, StringComparison.OrdinalIgnoreCase)) return;

        e.Cancel = true;
        OpenExternal(e.Uri);
    }

    private void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        if (e.Uri.Contains("oauth.vk.com", StringComparison.OrdinalIgnoreCase))
            OpenOAuthWindow();
        else
            OpenExternal(e.Uri);
    }

    private static void OpenExternal(string uri)
    {
        try
        {
            if (Uri.TryCreate(uri, UriKind.Absolute, out var parsed) &&
                (parsed.Scheme == Uri.UriSchemeHttp || parsed.Scheme == Uri.UriSchemeHttps))
            {
                Process.Start(new ProcessStartInfo(parsed.ToString()) { UseShellExecute = true });
            }
        }
        catch (Exception ex)
        {
            Debug.WriteLine("OpenExternal failed: " + ex);
        }
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var document = JsonDocument.Parse(e.WebMessageAsJson);
            var root = document.RootElement;
            if (!root.TryGetProperty("type", out var typeElement)) return;
            var type = typeElement.GetString();

            if (type == "auth")
            {
                if (root.TryGetProperty("action", out var authAction) && authAction.GetString() == "oauth")
                    OpenOAuthWindow();
                return;
            }

            if (type != "window" || !root.TryGetProperty("action", out var actionElement)) return;

            switch (actionElement.GetString())
            {
                case "minimize":
                    WindowState = WindowState.Minimized;
                    break;
                case "maximize":
                    WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                    break;
                case "close":
                    HideToTray();
                    break;
                case "drag":
                    Dispatcher.BeginInvoke(new Action(() =>
                    {
                        if (_handle == IntPtr.Zero) return;
                        if (WindowState == WindowState.Maximized)
                        {
                            var mouse = Forms.Control.MousePosition;
                            var ratio = ActualWidth > 0 ? mouse.X / ActualWidth : 0.5;
                            WindowState = WindowState.Normal;
                            Left = mouse.X - (RestoreBounds.Width * ratio);
                            Top = Math.Max(0, mouse.Y - 18);
                        }
                        Native.ReleaseCapture();
                        Native.SendMessage(_handle, Native.WmNclButtonDown, Native.HtCaption, IntPtr.Zero);
                    }), DispatcherPriority.Input);
                    break;
                case "alwaysOnTop":
                    if (root.TryGetProperty("value", out var value))
                        Topmost = value.ValueKind == JsonValueKind.True;
                    break;
                case "opacity":
                    if (root.TryGetProperty("value", out var opacity) &&
                        opacity.TryGetDouble(out var amount))
                    {
                        ApplyAppearance(amount, null, null, null);
                    }
                    break;
                case "appearance":
                    var nextOpacity = root.TryGetProperty("opacity", out var opEl) && opEl.TryGetDouble(out var opVal)
                        ? opVal
                        : _windowOpacity;
                    var nextBlur = root.TryGetProperty("blurMode", out var blurEl) ? blurEl.GetString() : null;
                    var nextTint = root.TryGetProperty("tintColor", out var tintEl) ? tintEl.GetString() : null;
                    var nextTheme = root.TryGetProperty("theme", out var themeEl) ? themeEl.GetString() : null;
                    ApplyAppearance(nextOpacity, nextBlur, nextTint, nextTheme);
                    break;
            }
        }
        catch (JsonException)
        {
        }
    }

    private void OpenOAuthWindow()
    {
        if (_oauth is { IsLoaded: true })
        {
            _oauth.Activate();
            return;
        }

        _oauth = new OAuthWindow(_baseUrl, _appToken)
        {
            Owner = this
        };
        _oauth.Authenticated += OnOAuthAuthenticated;
        _oauth.Closed += (_, _) => _oauth = null;
        _oauth.Show();
    }

    private void OnOAuthAuthenticated(string? warning)
    {
        Web.CoreWebView2?.PostWebMessageAsJson("{\"type\":\"auth-changed\"}");
        if (!string.IsNullOrWhiteSpace(warning))
        {
            MessageBox.Show(this, warning, "Вход через VK", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
    }

    private void OnClosing(object? sender, CancelEventArgs e)
    {
        if (_allowClose) return;
        e.Cancel = true;
        HideToTray();
    }

    private void OnClosed(object? sender, EventArgs e)
    {
        if (_handle != IntPtr.Zero)
        {
            Native.UnregisterHotKey(_handle, HotkeyToggle);
            Native.UnregisterHotKey(_handle, HotkeyNext);
            Native.UnregisterHotKey(_handle, HotkeyPrev);
            Native.DisableAcrylic(_handle);
        }

        _source?.RemoveHook(WndProc);
        _tray?.Dispose();
        _trayIcon?.Dispose();
        Web.Dispose();
    }

    private void ExitApplication()
    {
        _allowClose = true;
        Close();
        Application.Current.Shutdown();
    }
}
