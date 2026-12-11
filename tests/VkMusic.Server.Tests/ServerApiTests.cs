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
        Assert.Equal("dark", settings.GetProperty("theme").GetString());
        Assert.Equal("#ffffff", settings.GetProperty("accent").GetString());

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

    [Fact]
    public async Task Profile_RequiresSession_AndReturnsUserStats()
    {
        var client = Client();
        var unauth = await client.GetAsync("/api/app/profile");
        Assert.Equal(HttpStatusCode.Unauthorized, unauth.StatusCode);

        var reg = await client.PostAsJsonAsync("/api/app/register", new
        {
            email = "profile@example.com",
            password = "password123",
            displayName = "Михаил"
        });
        Assert.Equal(HttpStatusCode.OK, reg.StatusCode);

        await client.PostAsync("/api/app/likes/demo_1", null);
        await client.PostAsJsonAsync("/api/app/playlists", new { title = "Мой плейлист" });
        await client.PostAsJsonAsync("/api/playback/event", new { trackId = "demo_1", type = "play", position = 0 });
        await client.PostAsJsonAsync("/api/playback/event", new { trackId = "demo_1", type = "complete", position = 26 });

        var profileResp = await client.GetAsync("/api/app/profile");
        Assert.Equal(HttpStatusCode.OK, profileResp.StatusCode);

        var profile = await profileResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("profile@example.com", profile.GetProperty("user").GetProperty("email").GetString());
        Assert.Equal("Михаил", profile.GetProperty("user").GetProperty("displayName").GetString());
        Assert.False(profile.GetProperty("isDemo").GetBoolean());

        var stats = profile.GetProperty("stats");
        Assert.Equal(1, stats.GetProperty("likesCount").GetInt32());
        Assert.Equal(1, stats.GetProperty("playlistsCount").GetInt32());
        Assert.Equal(0, stats.GetProperty("cachedCount").GetInt32());
        Assert.True(stats.GetProperty("playsCount").GetInt32() >= 1);
        Assert.True(stats.GetProperty("completedCount").GetInt32() >= 1);
    }

    [Fact]
    public async Task Settings_WindowOpacity_PersistsMin20Percent()
    {
        var client = Client();

        var clamped = await (await client.PutAsJsonAsync("/api/settings", new { windowOpacity = 0.05 }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0.2, clamped.GetProperty("windowOpacity").GetDouble(), precision: 2);

        var custom = await (await client.PutAsJsonAsync("/api/settings", new { windowOpacity = 0.35, blurMode = "acrylic" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0.35, custom.GetProperty("windowOpacity").GetDouble(), precision: 2);
        Assert.Equal("acrylic", custom.GetProperty("blurMode").GetString());

        var reloaded = await client.GetFromJsonAsync<JsonElement>("/api/settings");
        Assert.Equal(0.35, reloaded.GetProperty("windowOpacity").GetDouble(), precision: 2);
    }

    [Fact]
    public async Task Background_UploadGetAndDelete_Roundtrips()
    {
        var client = Client();

        var missing = await client.GetAsync("/api/background");
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);

        // Minimal 1x1 GIF header
        var gifBytes = new byte[] { 0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00 };
        using (var form = new MultipartFormDataContent())
        {
            var fileContent = new ByteArrayContent(gifBytes);
            fileContent.Headers.ContentType = MediaTypeHeaderValue.Parse("image/gif");
            form.Add(fileContent, "file", "wallpaper.gif");

            var upload = await client.PostAsync("/api/background", form);
            Assert.Equal(HttpStatusCode.OK, upload.StatusCode);
            var settings = await upload.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("image", settings.GetProperty("backgroundKind").GetString());
            Assert.False(string.IsNullOrWhiteSpace(settings.GetProperty("backgroundFileName").GetString()));
        }

        var fetched = await client.GetAsync("/api/background");
        Assert.Equal(HttpStatusCode.OK, fetched.StatusCode);
        Assert.Equal("image/gif", fetched.Content.Headers.ContentType?.MediaType);
        Assert.Equal(gifBytes, await fetched.Content.ReadAsByteArrayAsync());

        // Unsupported file extension rejected
        using (var badForm = new MultipartFormDataContent())
        {
            badForm.Add(new ByteArrayContent(new byte[] { 1, 2, 3 }), "file", "bad.exe");
            var badResp = await client.PostAsync("/api/background", badForm);
            Assert.Equal(HttpStatusCode.BadRequest, badResp.StatusCode);
        }

        // Delete removes background
        var deleted = await client.DeleteAsync("/api/background");
        Assert.Equal(HttpStatusCode.OK, deleted.StatusCode);
        var afterDelete = await deleted.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("none", afterDelete.GetProperty("backgroundKind").GetString());

        var gone = await client.GetAsync("/api/background");
        Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);
    }

    [Fact]
    public async Task Cover_WithoutQuery_Returns400()
    {
        var client = Client();
        var resp = await client.GetAsync("/api/cover");
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Mix_SupportsSourceModes_LikesVkAndMixed()
    {
        var client = Client();
        await client.PostAsync("/api/app/demo", null);
        await client.PostAsync("/api/app/likes/demo_1", null);

        var likesMix = await client.GetFromJsonAsync<JsonElement>("/api/mix/queue?count=6&novelty=0.3&seed=7&source=likes");
        Assert.Equal("likes", likesMix.GetProperty("source").GetString());
        Assert.True(likesMix.GetProperty("queue").GetArrayLength() > 0);

        var vkMix = await client.GetFromJsonAsync<JsonElement>("/api/mix/queue?count=6&novelty=0.5&seed=7&source=vk");
        Assert.Equal("vk", vkMix.GetProperty("source").GetString());
        Assert.True(vkMix.GetProperty("queue").GetArrayLength() > 0);

        var combined = await client.GetFromJsonAsync<JsonElement>("/api/mix/queue?count=6&novelty=0.5&seed=7&source=mixed");
        Assert.Equal("mixed", combined.GetProperty("source").GetString());
        Assert.True(combined.GetProperty("queue").GetArrayLength() > 0);
    }

    public void Dispose()
    {
        _factory.Dispose();
        try { Directory.Delete(_dataDir, recursive: true); } catch { }
    }
}
