using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using VkMusic.Core.Storage;

namespace VkMusic.Desktop;

/// <summary>Отдельное окно OAuth: логин VK, перехват redirect с access_token и сохранение сессии на сервере.</summary>
public partial class OAuthWindow : Window
{
    private const string RedirectUri = "https://oauth.vk.com/blank.html";
    private const string ClientId = "2685278";

    private readonly string _baseUrl;
    private readonly string _appToken;
    private bool _completed;

    public OAuthWindow(string baseUrl, string appToken)
    {
        _baseUrl = baseUrl.TrimEnd('/');
        _appToken = appToken;
        InitializeComponent();
        Loaded += OnLoaded;
    }

    public event Action<string?>? Authenticated;

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        Loaded -= OnLoaded;
        try
        {
            var dataDir = Path.Combine(DataPaths.ResolveRoot(), "WebView2");
            Directory.CreateDirectory(dataDir);
            var environment = await CoreWebView2Environment.CreateAsync(null, dataDir);
            await Web.EnsureCoreWebView2Async(environment);
            Web.DefaultBackgroundColor = System.Drawing.Color.FromArgb(11, 15, 26);

            var core = Web.CoreWebView2;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.NavigationStarting += OnNavigationStarting;
            core.NavigationCompleted += (_, args) =>
            {
                if (!args.IsSuccess && !_completed)
                    Status.Text = "Страница входа не загрузилась. Проверьте подключение к интернету.";
            };

            var url = "https://oauth.vk.com/authorize" +
                      "?client_id=" + ClientId +
                      "&scope=" + Uri.EscapeDataString("audio,offline") +
                      "&redirect_uri=" + Uri.EscapeDataString(RedirectUri) +
                      "&display=page&response_type=token&revoke=1&v=5.199";
            core.Navigate(url);
        }
        catch (Exception ex)
        {
            Status.Text = "Не удалось открыть окно VK: " + ex.Message;
        }
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (!e.Uri.StartsWith(RedirectUri, StringComparison.OrdinalIgnoreCase)) return;

        var token = ParseAccessToken(e.Uri);
        if (string.IsNullOrWhiteSpace(token)) return;

        e.Cancel = true;
        _ = CompleteAsync(token);
    }

    private async Task CompleteAsync(string token)
    {
        if (_completed) return;
        _completed = true;
        Status.Text = "Проверяем токен и загружаем профиль…";

        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
            using var request = new HttpRequestMessage(HttpMethod.Post, _baseUrl + "/api/auth/token");
            request.Headers.Add("X-VKM-Token", _appToken);
            request.Content = JsonContent.Create(new { token });
            using var response = await http.SendAsync(request);
            var body = await response.Content.ReadAsStringAsync();

            if (!response.IsSuccessStatusCode)
            {
                Status.Text = "VK отклонил вход: " + ExtractError(body) + " Попробуйте ещё раз.";
                _completed = false;
                return;
            }

            string? warning = null;
            try
            {
                using var document = JsonDocument.Parse(body);
                var root = document.RootElement;
                if (root.TryGetProperty("audioAvailable", out var audio) && audio.ValueKind == JsonValueKind.False &&
                    root.TryGetProperty("warning", out var warningElement))
                {
                    warning = warningElement.GetString();
                }
            }
            catch (JsonException)
            {
            }

            Authenticated?.Invoke(warning);
            Close();
        }
        catch (Exception ex)
        {
            Status.Text = "Ошибка входа: " + ex.Message;
            _completed = false;
        }
    }

    private static string? ParseAccessToken(string uri)
    {
        try
        {
            var parsed = new Uri(uri);
            var payload = parsed.Fragment.TrimStart('#');
            if (payload.Length == 0) payload = parsed.Query.TrimStart('?');

            foreach (var part in payload.Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var pair = part.Split('=', 2);
                if (pair.Length == 2 && pair[0] == "access_token")
                    return Uri.UnescapeDataString(pair[1]);
            }
        }
        catch (UriFormatException)
        {
        }

        return null;
    }

    private static string ExtractError(string body)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            if (root.TryGetProperty("error", out var error))
            {
                if (error.ValueKind == JsonValueKind.Object && error.TryGetProperty("message", out var message))
                    return message.GetString() ?? "неизвестная ошибка";
                if (error.ValueKind == JsonValueKind.String)
                    return error.GetString() ?? "неизвестная ошибка";
            }
        }
        catch (JsonException)
        {
        }

        return "неизвестная ошибка";
    }

    private void OnCloseClick(object sender, RoutedEventArgs e) => Close();
}
