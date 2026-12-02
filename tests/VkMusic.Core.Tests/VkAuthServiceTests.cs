using System.Net;
using VkMusic.Core.Auth;
using VkMusic.Core.Models;
using VkMusic.Core.Vk;
using Xunit;

namespace VkMusic.Core.Tests;

public sealed class VkAuthServiceTests
{
    private static (VkAuthService Service, MockHttpHandler Handler) Create(
        Func<HttpRequestMessage, string, int, HttpResponseMessage> responder)
    {
        var handler = new MockHttpHandler(responder);
        var http = new HttpClient(handler) { BaseAddress = new Uri("https://api.vk.com/method/") };
        var options = new VkOptions { RetryBaseDelayMs = 0, RateLimitPerSecond = 0 };
        return (new VkAuthService(http, options), handler);
    }

    [Fact]
    public void OAuthUrl_ContainsExpectedParameters()
    {
        var url = new VkOptions().BuildOAuthUrl();

        Assert.Contains("client_id=2685278", url);
        Assert.Contains("scope=audio%2Coffline", url);
        Assert.Contains("redirect_uri=https%3A%2F%2Foauth.vk.com%2Fblank.html", url);
        Assert.Contains("response_type=token", url);
        Assert.Contains("v=5.199", url);
    }

    [Fact]
    public async Task ImportToken_ValidatesViaUsersGet()
    {
        const string userJson = """
        {"response":[{"id":42,"first_name":"Ivan","last_name":"Petrov"}]}
        """;
        var (service, handler) = Create((_, _, _) => MockHttpHandler.Json(userJson));

        var session = await service.ImportTokenAsync("TOKEN");

        Assert.Equal("TOKEN", session.AccessToken);
        Assert.Equal(42, session.UserId);
        Assert.Equal(AuthProvider.ManualToken, session.Provider);
        Assert.False(session.IsDemo);
        Assert.Contains("access_token=TOKEN", handler.Requests[0].Uri.Query);
    }

    [Fact]
    public async Task ImportToken_ExtractsTokenFromRedirectUrl()
    {
        const string userJson = """
        {"response":[{"id":42,"first_name":"Ivan","last_name":"Petrov"}]}
        """;
        var (service, handler) = Create((_, _, _) => MockHttpHandler.Json(userJson));

        var session = await service.ImportTokenAsync(
            "https://oauth.vk.com/blank.html#access_token=URLTOKEN&expires_in=0&user_id=42");

        Assert.Equal("URLTOKEN", session.AccessToken);
        Assert.Contains("access_token=URLTOKEN", handler.Requests[0].Uri.Query);
        Assert.DoesNotContain("expires_in", handler.Requests[0].Uri.Query);
    }

    [Fact]
    public async Task ImportToken_StripsBearerPrefixAndQuotes()
    {
        const string userJson = """
        {"response":[{"id":42,"first_name":"Ivan","last_name":"Petrov"}]}
        """;
        var (service, _) = Create((_, _, _) => MockHttpHandler.Json(userJson));

        var session = await service.ImportTokenAsync("  \"Bearer TOKEN\"  ");

        Assert.Equal("TOKEN", session.AccessToken);
    }

    [Fact]
    public async Task ImportToken_InvalidThrows()
    {
        var (service, _) = Create((_, _, _) =>
            MockHttpHandler.Json("""{"error":{"error_code":5,"error_msg":"User authorization failed"}}"""));

        await Assert.ThrowsAsync<VkApiException>(() => service.ImportTokenAsync("BAD"));
    }

    [Fact]
    public async Task StartPassword_RedirectWithToken_ReturnsDone()
    {
        var (service, handler) = Create((_, _, _) => MockHttpHandler.Redirect(
            "https://m.vk.com/login?act=login&access_token=SECRET&user_id=42&expires_in=0"));

        var result = await service.StartPasswordAsync("+79990000000", "pass");

        Assert.Equal(AuthStatus.Done, result.Status);
        Assert.NotNull(result.Session);
        Assert.Equal("SECRET", result.Session!.AccessToken);
        Assert.Equal(42, result.Session.UserId);
        Assert.Contains("login.vk.com", handler.Requests[0].Uri.Host);
        Assert.Contains("email=%2B79990000000", handler.Requests[0].Body);
    }

    [Fact]
    public async Task StartPassword_NeedSmsCode()
    {
        var (service, _) = Create((_, _, _) => MockHttpHandler.Html(
            "<html><form action=\"https://api.vk.com/method/auth.validatePhone\">auth.validatePhone</form></html>"));

        var result = await service.StartPasswordAsync("+79990000000", "pass");

        Assert.Equal(AuthStatus.NeedSmsCode, result.Status);
        Assert.False(string.IsNullOrWhiteSpace(result.ChallengeId));
        Assert.Null(result.Session);
    }

    [Fact]
    public async Task StartPassword_NeedTwoFactor()
    {
        var (service, _) = Create((_, _, _) => MockHttpHandler.Html(
            "<html><body>Enter 2fa password: <input name=\"password\"></body></html>"));

        var result = await service.StartPasswordAsync("+79990000000", "pass");

        Assert.Equal(AuthStatus.NeedTwoFactor, result.Status);
        Assert.False(string.IsNullOrWhiteSpace(result.ChallengeId));
    }

    [Fact]
    public async Task StartPassword_UnexpectedPageFails()
    {
        var (service, _) = Create((_, _, _) => MockHttpHandler.Html("<html>unknown</html>"));

        var result = await service.StartPasswordAsync("+79990000000", "pass");

        Assert.Equal(AuthStatus.Failed, result.Status);
        Assert.False(string.IsNullOrWhiteSpace(result.Message));
    }

    [Fact]
    public async Task SubmitCode_WithoutChallengeFails()
    {
        var (service, _) = Create((_, _, _) => MockHttpHandler.Json("{}"));
        var result = await service.SubmitCodeAsync("12345");
        Assert.Equal(AuthStatus.Failed, result.Status);
    }

    [Fact]
    public async Task SubmitCode_AfterChallenge_ReturnsDone()
    {
        var (service, handler) = Create((req, _, n) =>
        {
            if (n == 1)
                return MockHttpHandler.Html("<html>auth.validatePhone</html>");
            return MockHttpHandler.Json("""{"response":{"type":"silent_token","token":"SILENT","user_id":77}}""");
        });

        var start = await service.StartPasswordAsync("+79990000000", "pass");
        Assert.Equal(AuthStatus.NeedSmsCode, start.Status);

        var result = await service.SubmitCodeAsync("12345");

        Assert.Equal(AuthStatus.Done, result.Status);
        Assert.Equal("SILENT", result.Session!.AccessToken);
        Assert.Equal(77, result.Session.UserId);
        Assert.Contains("validatePhone", handler.Requests[1].Uri.AbsolutePath);
        Assert.Contains("code=12345", handler.Requests[1].Body);
    }

    [Fact]
    public void CreateDemoSession_IsDemo()
    {
        var (service, _) = Create((_, _, _) => MockHttpHandler.Json("{}"));
        var session = service.CreateDemoSession();

        Assert.True(session.IsDemo);
        Assert.Equal(AuthProvider.Demo, session.Provider);
        Assert.Equal("demo", session.AccessToken);
    }

    [Fact]
    public async Task ValidateToken_UsesProviderAndUser()
    {
        const string userJson = """{"response":[{"id":5,"first_name":"A","last_name":"B"}]}""";
        var (service, _) = Create((_, _, _) => MockHttpHandler.Json(userJson));

        var session = await service.ValidateTokenAsync("T", AuthProvider.OAuth);

        Assert.Equal(AuthProvider.OAuth, session.Provider);
        Assert.Equal(5, session.UserId);
        Assert.False(session.IsDemo);
    }
}
