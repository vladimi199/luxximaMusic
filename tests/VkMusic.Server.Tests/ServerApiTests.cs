using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace VkMusic.Server.Tests;

public sealed class ServerApiTests : IDisposable
{
    private readonly WebApplicationFactory<Program> _factory;
    private readonly string _dataDir;

    public ServerApiTests()
    {
        _dataDir = Path.Combine(AppContext.BaseDirectory, "testdata", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_dataDir);
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseSetting("App:Token", "test-token");
            builder.UseSetting("App:DataDir", _dataDir);
        });
    }

    private HttpClient Client(bool withToken = true)
    {
        var client = _factory.CreateClient();
        if (withToken)
            client.DefaultRequestHeaders.Add("X-VKM-Token", "test-token");
        return client;
    }

    [Fact]
    public async Task Health_IsPublic()
    {
        var response = await Client(withToken: false).GetAsync("/api/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("ok", doc.RootElement.GetProperty("status").GetString());
        Assert.True(doc.RootElement.TryGetProperty("version", out _));
    }

    [Fact]
    public async Task Library_WithoutToken_Returns401()
    {
        var response = await Client(withToken: false).GetAsync("/api/library");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Root_WithTokenQuery_SetsCookieThatAuthorizesApi()
    {
        var client = Client(withToken: false);
        var root = await client.GetAsync("/?k=test-token");
        Assert.Equal(HttpStatusCode.OK, root.StatusCode);
        Assert.Contains("vkm_session", root.Headers.GetValues("Set-Cookie").First());

        var settings = await client.GetAsync("/api/settings");
        Assert.Equal(HttpStatusCode.OK, settings.StatusCode);
    }

    [Fact]
    public async Task DemoLogin_EnablesLibraryPlaylistsSearchMixAndSettings()
    {
        var client = Client(withToken: false);
        await client.GetAsync("/?k=test-token");

        var login = await client.PostAsync("/api/auth/demo", null);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);

        var status = await client.GetFromJsonAsync<JsonElement>("/api/auth/status");
        Assert.True(status.GetProperty("authenticated").GetBoolean());
        Assert.True(status.GetProperty("demo").GetBoolean());

        var library = await client.GetFromJsonAsync<JsonElement>("/api/library?offset=0&count=5");
        Assert.Equal(5, library.GetProperty("tracks").GetArrayLength());
        Assert.True(library.GetProperty("totalTracks").GetInt32() >= 10);
        Assert.True(library.GetProperty("playlists").GetArrayLength() > 0);

        var playlists = library.GetProperty("playlists");
        var playlistId = playlists[0].GetProperty("key").GetString()!;
        var playlist = await client.GetFromJsonAsync<JsonElement>($"/api/playlists/{playlistId}");
        Assert.True(playlist.GetProperty("tracks").GetArrayLength() > 0);

        var search = await client.GetFromJsonAsync<JsonElement>("/api/search?q=night");
        Assert.True(search.GetProperty("tracks").GetArrayLength() > 0);

        var mix = await client.GetFromJsonAsync<JsonElement>("/api/mix/queue?count=8&novelty=0.5&seed=42");
        Assert.Equal(8, mix.GetProperty("queue").GetArrayLength());
        Assert.False(string.IsNullOrWhiteSpace(mix.GetProperty("queue")[0].GetProperty("reason").GetString()));

        var settings = await client.GetFromJsonAsync<JsonElement>("/api/settings");
        Assert.Equal("#1b1bff", settings.GetProperty("accent").GetString());

        settings = await (await client.PutAsJsonAsync("/api/settings", new { accent = "#ff0000", windowOpacity = 0.6 }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("#ff0000", settings.GetProperty("accent").GetString());
    }

    [Fact]
    public async Task Stream_DemoTrack_SupportsRange()
    {
        var client = Client();
        await client.PostAsync("/api/auth/demo", null);

        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/stream/demo_1");
        request.Headers.Range = new RangeHeaderValue(0, 99);
        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.PartialContent, response.StatusCode);
        Assert.Equal(100, (await response.Content.ReadAsByteArrayAsync()).Length);
        Assert.NotNull(response.Content.Headers.ContentRange);
        Assert.StartsWith("bytes 0-99/", response.Content.Headers.ContentRange!.ToString());
    }

    [Fact]
    public async Task PlaybackEvent_IsRecordedInHistory()
    {
        var client = Client();
        await client.PostAsync("/api/auth/demo", null);

        var response = await client.PostAsJsonAsync("/api/playback/event", new
        {
            trackId = "demo_1",
            type = "play",
            position = 0
        });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var history = await client.GetFromJsonAsync<JsonElement>("/api/history");
        Assert.True(history.GetProperty("events").GetArrayLength() >= 1);
    }

    public void Dispose()
    {
        _factory.Dispose();
        try { Directory.Delete(_dataDir, recursive: true); } catch { }
    }
}
