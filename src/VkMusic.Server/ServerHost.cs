using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.FileProviders;
using Serilog;
using VkMusic.Core.Storage;
using VkMusic.Server;

namespace VkMusic.Server;

/// <summary>Собирает in-process Kestrel-приложение. Используется и exe-сервером, и WPF-хостом.</summary>
public static class ServerHost
{
    public const string SessionCookie = "vkm_session";

    public static WebApplication Build(string[] args, string? dataDir = null, string? appToken = null, string? webRoot = null, string? url = null)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = args,
            ContentRootPath = AppContext.BaseDirectory
        });

        builder.Services.AddOpenApi();
        builder.Services.ConfigureHttpJsonOptions(o =>
        {
            o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        });
        builder.Services.AddSingleton(sp =>
        {
            var cfg = sp.GetRequiredService<IConfiguration>();
            var root = dataDir ?? cfg["App:DataDir"] ?? Environment.GetEnvironmentVariable("VKMUSIC_DATA_DIR") ?? DataPaths.ResolveRoot();
            var token = appToken ?? cfg["App:Token"] ?? Environment.GetEnvironmentVariable("VKMUSIC_APP_TOKEN");
            if (string.IsNullOrWhiteSpace(token))
            {
                var paths = new DataPaths(root);
                token = ReadOrCreateToken(paths.TokenFile);
            }

            return new AppState(root, token);
        });

        builder.Host.UseSerilog((_, cfg) => cfg
            .MinimumLevel.Information()
            .WriteTo.Console()
            .Filter.ByExcluding(e =>
                e.Properties.ContainsKey("AccessToken") || e.Properties.ContainsKey("Password")));

        if (!string.IsNullOrWhiteSpace(url))
            builder.WebHost.UseUrls(url);

        var app = builder.Build();

        var root = webRoot ?? Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (Directory.Exists(root))
        {
            var provider = new PhysicalFileProvider(root);
            app.UseStaticFiles(new StaticFileOptions { FileProvider = provider });
        }

        app.Use(async (ctx, next) =>
        {
            var state = ctx.RequestServices.GetRequiredService<AppState>();
            if (ctx.Request.Path.StartsWithSegments("/api") &&
                !ctx.Request.Path.StartsWithSegments("/api/health"))
            {
                var provided = ctx.Request.Headers["X-VKM-Token"].FirstOrDefault() ??
                               ctx.Request.Cookies[SessionCookie];
                if (!string.Equals(provided, state.AppToken, StringComparison.Ordinal))
                {
                    ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    await ctx.Response.WriteAsJsonAsync(new { error = new { code = "unauthorized", message = "Локальная сессия не подтверждена." } });
                    return;
                }
            }

            var userToken = ctx.Request.Cookies[AccountEndpoints.UserCookie];
            var user = state.Accounts.ResolveSession(userToken);
            if (user is not null) ctx.Items["app_user"] = user;

            await next();
        });

        app.MapOpenApi();
        app.MapGet("/", (HttpContext ctx, AppState state) =>
        {
            if (ctx.Request.Query.TryGetValue("k", out var key) &&
                string.Equals(key, state.AppToken, StringComparison.Ordinal))
            {
                ctx.Response.Cookies.Append(SessionCookie, state.AppToken, new CookieOptions
                {
                    HttpOnly = true,
                    SameSite = SameSiteMode.Lax,
                    Path = "/",
                    IsEssential = true
                });
            }

            return Index(root);
        });

        app.MapVkMusicApi();
        app.MapAccountApi();

        app.MapFallback((HttpContext ctx) =>
        {
            if (ctx.Request.Path.StartsWithSegments("/api"))
                return Results.Json(new { error = new { code = "not_found", message = "Метод не найден." } }, statusCode: 404);
            return Index(root);
        });

        return app;
    }

    private static IResult Index(string webRoot)
    {
        var index = Path.Combine(webRoot, "index.html");
        return File.Exists(index)
            ? Results.File(index, "text/html; charset=utf-8")
            : Results.Content("<!doctype html><html lang=\"ru\"><meta charset=\"utf-8\"><title>VK Music</title><body style=\"background:#0b0f1a;color:#e5e7eb;font-family:Segoe UI\"><p>VK Music Desktop: фронтенд не собран. Выполните <code>npm run build</code> в папке <code>web</code>.</p></body></html>", "text/html; charset=utf-8");
    }

    private static string ReadOrCreateToken(string path)
    {
        try
        {
            if (File.Exists(path))
            {
                var existing = File.ReadAllText(path).Trim().Trim('\uFEFF');
                if (existing.Length >= 16) return existing;
            }
        }
        catch (IOException)
        {
        }

        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, token, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
        return token;
    }
}
