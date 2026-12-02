using VkMusic.Server;

var app = ServerHost.Build(args);
await app.RunAsync();
