namespace VkMusic.Core.Vk;

public sealed class VkApiException : Exception
{
    public VkApiException(int errorCode, string message, string method, string? requestParams = null)
        : base(string.IsNullOrWhiteSpace(message) ? $"VK API error {errorCode}" : message)
    {
        ErrorCode = errorCode;
        Method = method;
        RequestParams = requestParams;
    }

    public int ErrorCode { get; }
    public string Method { get; }
    public string? RequestParams { get; }

    public bool IsAuthError => ErrorCode == 5;
    public bool IsRateLimit => ErrorCode == 6;
    public bool IsAudioDenied => ErrorCode is 200 or 201 or 203 or 8;
}
