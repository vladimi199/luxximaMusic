using System.Net;
using System.Text;
using VkMusic.Core.Accounts;
using VkMusic.Core.Catalog;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed class AccountStoreTests : IDisposable
{
    private readonly TempDir _dir = new();
    private readonly AccountStore _store;

    public AccountStoreTests() => _store = new AccountStore(Path.Combine(_dir.Path, "users.db"));

    public void Dispose()
    {
        _store.Dispose();
        _dir.Dispose();
    }

    [Fact]
    public void Register_then_login_returns_same_user()
    {
        var user = _store.Register("Mike@Example.com ", "correct-horse", "Mike");
        var login = _store.Login("mike@example.com", "correct-horse");

        Assert.NotNull(login);
        Assert.Equal(user.Id, login!.Id);
        Assert.Equal("Mike", login.DisplayName);
    }

    [Fact]
    public void Login_rejects_wrong_password_and_unknown_email()
    {
        _store.Register("mike@example.com", "correct-horse", "Mike");

        Assert.Null(_store.Login("mike@example.com", "wrong-password"));
        Assert.Null(_store.Login("nobody@example.com", "correct-horse"));
    }

    [Fact]
    public void Register_rejects_duplicate_email()
    {
        _store.Register("mike@example.com", "correct-horse", "Mike");
        Assert.Throws<AccountException>(() => _store.Register("MIKE@example.com", "another-pass", "Mike"));
    }

    [Fact]
    public void Session_resolves_until_revoked()
    {
        var user = _store.Register("mike@example.com", "correct-horse", "Mike");
        var session = _store.CreateSession(user);

        Assert.Equal(user.Id, _store.ResolveSession(session.Token)!.Id);
        _store.RevokeSession(session.Token);
        Assert.Null(_store.ResolveSession(session.Token));
    }

    [Fact]
    public void Likes_toggle_and_survive_new_session()
    {
        var user = _store.Register("mike@example.com", "correct-horse", "Mike");

        Assert.True(_store.ToggleLike(user.Id, "ia.NS050.track"));
        Assert.Contains("ia.NS050.track", _store.GetLikes(user.Id));
        Assert.False(_store.ToggleLike(user.Id, "ia.NS050.track"));
        Assert.Empty(_store.GetLikes(user.Id));
    }

    [Fact]
    public void Playlist_adds_track_once()
    {
        var user = _store.Register("mike@example.com", "correct-horse", "Mike");
        var playlist = _store.CreatePlaylist(user.Id, "Моё");

        _store.AddTrackToPlaylist(user.Id, playlist.Id, "ia.NS050.track");
        _store.AddTrackToPlaylist(user.Id, playlist.Id, "ia.NS050.track");

        Assert.Single(_store.GetPlaylistTracks(user.Id, playlist.Id));
        Assert.Single(_store.GetPlaylists(user.Id));
    }

    [Fact]
    public void Demo_user_is_reused()
    {
        var first = _store.EnsureDemoUser();
        var second = _store.EnsureDemoUser();

        Assert.Equal(first.Id, second.Id);
        Assert.Equal("demo@vk.local", first.Email);
    }
}

public sealed class InternetArchiveCatalogTests
{
    [Fact]
    public void Track_key_roundtrips_file_names_with_dots_and_spaces()
    {
        var key = InternetArchiveCatalog.TrackKey("NS050", "01 - My Track.mp3");

        Assert.True(InternetArchiveCatalog.TryParseTrackKey(key, out var item, out var file));
        Assert.Equal("NS050", item);
        Assert.Equal("01 - My Track.mp3", file);
    }

    [Fact]
    public async Task Home_maps_tracks_albums_and_covers()
    {
        var handler = new FakeIaHandler();
        using var http = new HttpClient(handler);
        var catalog = new InternetArchiveCatalog(http);

        var home = await catalog.GetHomeAsync(1, CancellationToken.None);

        Assert.Single(home.Albums);
        Assert.Equal("Another Day", home.Albums[0].Title);
        Assert.Single(home.Tracks);
        Assert.Equal("Christmas with Mr. Rice", home.Tracks[0].Title);
        Assert.Equal("Multi-Panel", home.Tracks[0].Artist);
        Assert.Equal(241, home.Tracks[0].DurationSec);
        Assert.Contains("01-track.png", home.Tracks[0].Photo);
        Assert.StartsWith("ia.NS050.", home.Tracks[0].Key);
    }

    private sealed class FakeIaHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var url = request.RequestUri!.ToString();
            var json = url.Contains("advancedsearch")
                ? """
                  {"response":{"docs":[{"identifier":"NS050","title":"Another Day","creator":"No-Source Netlabel","year":2012,"downloads":10}]}}
                  """
                : """
                  {"metadata":{"title":"Another Day","creator":"No-Source Netlabel","year":2012},
                   "files":[
                    {"name":"01-track.mp3","title":"Christmas with Mr. Rice","artist":"Multi-Panel","album":"Another Day","genre":"folk","length":"240.9"},
                    {"name":"01-track.png"}
                   ]}
                  """;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json")
            });
        }
    }
}
