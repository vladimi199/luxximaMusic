using System.Net;
using System.Net.Http.Headers;
using System.Text;
using VkMusic.Core.Catalog;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed class CoverArtServiceTests : IDisposable
{
    private readonly TempDir _dir = new();

    public void Dispose() => _dir.Dispose();

    [Fact]
    public async Task GetCoverAsync_FetchesFromItunes_AndCachesOnDisk()
    {
        var imageBytes = new byte[] { 0xFF, 0xD8, 0xFF, 0xE0, 0x01, 0x02, 0x03 };
        var calls = 0;

        var handler = new MockHttpHandler((req, _, _) =>
        {
            calls++;
            var uri = req.RequestUri!.ToString();
            if (uri.Contains("itunes.apple.com/search"))
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        """{"resultCount":1,"results":[{"artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/test/100x100bb.jpg"}]}""",
                        Encoding.UTF8,
                        "application/json")
                };
            }

            if (uri.Contains("300x300bb.jpg"))
            {
                var resp = new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new ByteArrayContent(imageBytes)
                };
                resp.Content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
                return resp;
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var http = new HttpClient(handler);
        var service = new CoverArtService(http, _dir.Path);

        var first = await service.GetCoverAsync("OBLADAET", "Осколок", null, CancellationToken.None);
        Assert.NotNull(first);
        Assert.Equal("image/jpeg", first.Value.ContentType);
        Assert.Equal(imageBytes, first.Value.Bytes);
        Assert.Equal(2, calls);

        // Второй запрос должен взять из дискового кэша без HTTP-запросов
        var second = await service.GetCoverAsync("OBLADAET", "Осколок", null, CancellationToken.None);
        Assert.NotNull(second);
        Assert.Equal(imageBytes, second.Value.Bytes);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task GetCoverAsync_FallsBackToDeezer_WhenItunesEmpty()
    {
        var pngBytes = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A };

        var handler = new MockHttpHandler((req, _, _) =>
        {
            var uri = req.RequestUri!.ToString();
            if (uri.Contains("itunes.apple.com/search"))
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("""{"resultCount":0,"results":[]}""", Encoding.UTF8, "application/json")
                };
            }

            if (uri.Contains("api.deezer.com/search"))
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        """{"data":[{"album":{"cover_medium":"https://e-cdns-images.dzcdn.net/images/cover/abc/250x250.png"}}]}""",
                        Encoding.UTF8,
                        "application/json")
                };
            }

            if (uri.Contains("dzcdn.net"))
            {
                var resp = new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new ByteArrayContent(pngBytes)
                };
                resp.Content.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                return resp;
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var http = new HttpClient(handler);
        var service = new CoverArtService(http, _dir.Path);

        var result = await service.GetCoverAsync("nyan.mp3", "одинокие слуги", null, CancellationToken.None);
        Assert.NotNull(result);
        Assert.Equal("image/png", result.Value.ContentType);
        Assert.Equal(pngBytes, result.Value.Bytes);
    }

    [Fact]
    public async Task GetCoverAsync_ReturnsNull_WhenNoSourceMatches()
    {
        var handler = new MockHttpHandler((_, _, _) => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"resultCount":0,"results":[],"data":[]}""", Encoding.UTF8, "application/json")
        });

        using var http = new HttpClient(handler);
        var service = new CoverArtService(http, _dir.Path);

        var result = await service.GetCoverAsync("unknown", "nonexistent", null, CancellationToken.None);
        Assert.Null(result);
    }
}
