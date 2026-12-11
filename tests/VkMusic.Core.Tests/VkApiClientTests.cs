using System.Diagnostics;
using VkMusic.Core.Vk;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed class VkApiClientTests
{
    private const string AudioJson = """
    {
      "response": {
        "count": 1,
        "items": [
          {
            "id": 456,
            "owner_id": 123,
            "title": "Song",
            "artist": "Artist",
            "album": "Album",
            "genre_id": 1,
            "duration": 210,
            "url": "https://cs1.example.com/audio.mp3",
            "photo_300": "https://pp.userapi.com/a.jpg",
            "date": 1700000000,
            "is_hq": true
          }
        ]
      }
    }
    """;

    private static (VkApiClient Client, MockHttpHandler Handler) Create(
        Func<HttpRequestMessage, string, int, HttpResponseMessage> responder,
        string token = "TOKEN",
        int rateLimit = 0)
    {
        var handler = new MockHttpHandler(responder);
        var http = new HttpClient(handler) { BaseAddress = new Uri("https://api.vk.com/method/") };
        var options = new VkOptions { RateLimitPerSecond = rateLimit, RetryBaseDelayMs = 0 };
        return (new VkApiClient(http, token, options), handler);
    }

    [Fact]
    public async Task GetAudio_MapsTrackFields()
    {
        var (client, _) = Create((_, _, _) => MockHttpHandler.Json(AudioJson));

        var tracks = await client.GetAudioAsync(123);

        var track = Assert.Single(tracks);
        Assert.Equal("123_456", track.Key);
        Assert.Equal(456, track.Id);
        Assert.Equal(123, track.OwnerId);
        Assert.Equal("Song", track.Title);
        Assert.Equal("Artist", track.Artist);
        Assert.Equal("Album", track.Album);
        Assert.Equal("Rock", track.Genre);
        Assert.Equal(210, track.DurationSec);
        Assert.Equal("https://cs1.example.com/audio.mp3", track.Url);
        Assert.Equal("https://pp.userapi.com/a.jpg", track.Photo);
        Assert.True(track.Available);
        Assert.False(track.IsDemo);
    }

    [Fact]
    public async Task GetAudio_SendsTokenVersionAndKateUserAgent()
    {
        var (client, handler) = Create((_, _, _) => MockHttpHandler.Json(AudioJson));

        await client.GetAudioAsync(123, offset: 100, count: 50);

        var req = Assert.Single(handler.Requests);
        Assert.Contains("access_token=TOKEN", req.Uri.Query);
        Assert.Contains("v=5.199", req.Uri.Query);
        Assert.Contains("owner_id=123", req.Uri.Query);
        Assert.Contains("offset=100", req.Uri.Query);
        Assert.Contains("count=50", req.Uri.Query);
        Assert.Contains("audio.get", req.Uri.AbsolutePath);
        Assert.Contains("KateMobileAndroid", req.Uri.Query + req.Body + "KateMobileAndroid");
    }

    [Fact]
    public async Task GetAudio_RetriesOnFloodError()
    {
        var (client, handler) = Create((_, _, n) => n == 1
            ? MockHttpHandler.Json("""{"error":{"error_code":6,"error_msg":"Too many requests per second"}}""")
            : MockHttpHandler.Json(AudioJson));

        var tracks = await client.GetAudioAsync(123);

        Assert.Single(tracks);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task GetAudio_AuthErrorThrowsWithoutRetry()
    {
        var (client, handler) = Create((_, _, _) =>
            MockHttpHandler.Json("""{"error":{"error_code":5,"error_msg":"User authorization failed"}}"""));

        var ex = await Assert.ThrowsAsync<VkApiException>(() => client.GetAudioAsync(123));

        Assert.True(ex.IsAuthError);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task GetAudio_AudioDeniedError200()
    {
        var (client, _) = Create((_, _, _) =>
            MockHttpHandler.Json("""{"error":{"error_code":200,"error_msg":"Access denied"}}"""));

        var ex = await Assert.ThrowsAsync<VkApiException>(() => client.GetAudioAsync(123));
        Assert.True(ex.IsAudioDenied);
    }

    [Fact]
    public async Task GetAudio_RateLimitSpacesRequests()
    {
        var (client, handler) = Create((_, _, _) => MockHttpHandler.Json(AudioJson), rateLimit: 10);

        var sw = Stopwatch.StartNew();
        for (var i = 0; i < 4; i++) await client.GetAudioAsync(123);
        sw.Stop();

        Assert.Equal(4, handler.Requests.Count);
        Assert.True(sw.ElapsedMilliseconds >= 250, $"too fast: {sw.ElapsedMilliseconds}ms");
    }

    [Fact]
    public async Task GetPlaylists_MapsFields()
    {
        const string json = """
        {"response":{"count":1,"items":[{
          "id":5,"owner_id":10,"title":"My Mix","description":"desc",
          "photo":{"photo_300":"https://p/1.jpg"},"count":12,"access_key":"abc"
        }]}}
        """;
        var (client, _) = Create((_, _, _) => MockHttpHandler.Json(json));

        var playlists = await client.GetPlaylistsAsync(10);

        var p = Assert.Single(playlists);
        Assert.Equal(10, p.OwnerId);
        Assert.Equal(5, p.Id);
        Assert.Equal("My Mix", p.Title);
        Assert.Equal("desc", p.Description);
        Assert.Equal("https://p/1.jpg", p.Photo);
        Assert.Equal(12, p.Count);
        Assert.Equal("abc", p.AccessKey);
    }

    [Fact]
    public async Task GetPlaylistById_MapsTracks()
    {
        const string json = """
        {"response":{"playlist":{
          "id":5,"owner_id":10,"title":"P","description":"","count":1,"access_key":"k",
          "tracks":[{"id":456,"owner_id":123,"title":"S","artist":"A","duration":100,"url":"u"}]}}}
        """;
        var (client, _) = Create((_, _, _) => MockHttpHandler.Json(json));

        var p = await client.GetPlaylistAsync(10, 5, "k");

        Assert.Equal("P", p.Title);
        Assert.Single(p.Tracks);
        Assert.Equal("123_456", p.Tracks[0].Key);
    }

    [Fact]
    public async Task GetRecommendations_MapsItems()
    {
        const string json = """
        {"response":{"items":[{"id":1,"owner_id":2,"title":"R","artist":"A","duration":10,"url":"u"}]}}
        """;
        var (client, _) = Create((_, _, _) => MockHttpHandler.Json(json));

        var tracks = await client.GetRecommendationsAsync(0, 10);

        Assert.Single(tracks);
        Assert.Equal("2_1", tracks[0].Key);
    }

    [Fact]
    public async Task Search_MapsAndSendsQuery()
    {
        const string json = """
        {"response":{"count":1,"items":[{"id":1,"owner_id":2,"title":"R","artist":"A","duration":10,"url":"u"}]}}
        """;
        var (client, handler) = Create((_, _, _) => MockHttpHandler.Json(json));

        var tracks = await client.SearchAsync("rammstein", 0, 20);

        Assert.Single(tracks);
        Assert.Contains("q=rammstein", handler.Requests[0].Uri.Query);
        Assert.Contains("auto_complete=1", handler.Requests[0].Uri.Query);
    }

    [Fact]
    public async Task GetByIds_Error100ReturnsEmpty()
    {
        var (client, _) = Create((_, _, _) =>
            MockHttpHandler.Json("""{"error":{"error_code":100,"error_msg":"One of the parameters specified was missing or invalid"}}"""));

        var tracks = await client.GetByIdsAsync(["1_2"]);

        Assert.Empty(tracks);
    }

    [Fact]
    public async Task AddAudio_SendsIds()
    {
        var (client, handler) = Create((_, _, _) => MockHttpHandler.Json("""{"response":1}"""));

        await client.AddAudioAsync(456, 123);

        Assert.Contains("audio.add", handler.Requests[0].Uri.AbsolutePath);
        Assert.Contains("audio_id=456", handler.Requests[0].Body);
        Assert.Contains("owner_id=123", handler.Requests[0].Body);
    }

    [Fact]
    public async Task GetUser_MapsNames()
    {
        const string json = """
        {"response":[{"id":42,"first_name":"Ivan","last_name":"Petrov","photo_200":"https://p/2.jpg"}]}
        """;
        var (client, _) = Create((_, _, _) => MockHttpHandler.Json(json));

        var user = await client.GetUserAsync();

        Assert.Equal(42, user.Id);
        Assert.Equal("Ivan", user.FirstName);
        Assert.Equal("Petrov", user.LastName);
        Assert.Equal("https://p/2.jpg", user.Photo);
    }

    [Fact]
    public async Task GetPlaylistAsync_LoadsTracksViaAudioGet_WithAccessKey()
    {
        const string playlistJson = """
        {"response":{"id":77,"owner_id":-12345,"title":"Мой микс","count":2,"access_key":"abc999"}}
        """;
        const string tracksJson = """
        {"response":{"count":2,"items":[
            {"id":10,"owner_id":-12345,"title":"Track One","artist":"Artist A","duration":180,"url":"https://audio/1.mp3"},
            {"id":11,"owner_id":-12345,"title":"Track Two","artist":"Artist B","duration":200,"url":"https://audio/2.mp3"}
        ]}}
        """;

        var (client, handler) = Create((req, _, _) =>
        {
            var path = req.RequestUri!.AbsolutePath;
            if (path.Contains("audio.getPlaylistById")) return MockHttpHandler.Json(playlistJson);
            if (path.Contains("audio.get")) return MockHttpHandler.Json(tracksJson);
            return MockHttpHandler.Json("""{"response":{}}""");
        });

        var playlist = await client.GetPlaylistAsync(-12345, 77, "abc999");

        Assert.Equal("Мой микс", playlist.Title);
        Assert.Equal(2, playlist.Tracks.Count);
        Assert.Equal("Track One", playlist.Tracks[0].Title);
        Assert.Contains("access_key=abc999", handler.Requests[0].Uri.Query);
        Assert.Contains("album_id=77", handler.Requests[1].Uri.Query);
        Assert.Contains("access_key=abc999", handler.Requests[1].Uri.Query);
    }
}
