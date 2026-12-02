using System.Net;
using System.Text;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed record RecordedRequest(HttpMethod Method, Uri Uri, string Body);

/// <summary>HttpMessageHandler-заглушка: сеть в тестах запрещена.</summary>
public sealed class MockHttpHandler : HttpMessageHandler
{
    private readonly Func<HttpRequestMessage, string, int, HttpResponseMessage> _responder;

    public MockHttpHandler(Func<HttpRequestMessage, string, int, HttpResponseMessage>? responder = null)
    {
        _responder = responder ?? ((_, _, _) => Json("{}"));
    }

    public List<RecordedRequest> Requests { get; } = new();
    public List<RecordedRequest> Log => Requests;

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var body = request.Content is null
            ? string.Empty
            : await request.Content.ReadAsStringAsync(cancellationToken);
        Requests.Add(new RecordedRequest(request.Method, request.RequestUri!, body));
        return _responder(request, body, Requests.Count);
    }

    public static HttpResponseMessage Json(string json) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(json, Encoding.UTF8, "application/json")
    };

    public static HttpResponseMessage Redirect(string location) => new(HttpStatusCode.Redirect)
    {
        Headers = { Location = new Uri(location) }
    };

    public static HttpResponseMessage Html(string html) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(html, Encoding.UTF8, "text/html")
    };
}
