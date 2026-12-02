using VkMusic.Core;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();

var app = builder.Build();

app.MapGet("/api/health", () => Results.Ok(new
{
    status = "ok",
    version = typeof(VkMusicInfo).Assembly.GetName().Version?.ToString() ?? "0.1.0",
    mode = "dev"
}));

app.Run();

public partial class Program;
