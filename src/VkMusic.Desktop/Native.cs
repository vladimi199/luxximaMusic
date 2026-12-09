using System.Runtime.InteropServices;

namespace VkMusic.Desktop;

/// <summary>Win32-эффекты окна: акрил, тёмная рамка, скругления, горячие клавиши.</summary>
internal static class Native
{
    private const int WcaAccentPolicy = 19;

    public const int WmHotkey = 0x0312;
    public const uint ModAlt = 0x0001;
    public const uint ModControl = 0x0002;
    public const uint ModNoRepeat = 0x4000;

    private enum AccentState
    {
        Disabled = 0,
        Gradient = 1,
        TransparentGradient = 2,
        BlurBehind = 3,
        AcrylicBlurBehind = 4
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct AccentPolicy
    {
        public AccentState AccentState;
        public int AccentFlags;
        public int GradientColor;
        public int AnimationId;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WindowCompositionAttributeData
    {
        public int Attribute;
        public IntPtr Data;
        public int SizeOfData;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Margins
    {
        public int Left;
        public int Right;
        public int Top;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    private static extern int SetWindowCompositionAttribute(IntPtr hwnd, ref WindowCompositionAttributeData data);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    [DllImport("dwmapi.dll")]
    private static extern int DwmExtendFrameIntoClientArea(IntPtr hwnd, ref Margins margins);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint modifiers, uint virtualKey);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    [DllImport("user32.dll")]
    public static extern bool DestroyIcon(IntPtr handle);

    [DllImport("user32.dll")]
    public static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    public const int WmNclButtonDown = 0x00A1;
    public static readonly IntPtr HtCaption = new(2);

    /// <summary>Расширяет стеклянную рамку DWM на всю клиентскую область окна.</summary>
    public static void ExtendGlassFrame(IntPtr hwnd)
    {
        var margins = new Margins { Left = -1, Right = -1, Top = -1, Bottom = -1 };
        DwmExtendFrameIntoClientArea(hwnd, ref margins);
    }

    /// <summary>Акриловое матовое размытие подложки окна (Windows 10/11).</summary>
    public static void EnableAcrylic(IntPtr hwnd, byte alpha = 0x78, byte r = 0x0A, byte g = 0x0A, byte b = 0x0C)
    {
        var safeAlpha = alpha == 0 ? (byte)1 : alpha;
        var policy = new AccentPolicy
        {
            AccentState = AccentState.AcrylicBlurBehind,
            AccentFlags = 2,
            // Формат 0xAABBGGRR.
            GradientColor = (safeAlpha << 24) | (b << 16) | (g << 8) | r
        };

        ApplyAccentPolicy(hwnd, policy);
    }

    /// <summary>Классическое размытие подложки окна (BlurBehind).</summary>
    public static void EnableBlurBehind(IntPtr hwnd)
    {
        var policy = new AccentPolicy
        {
            AccentState = AccentState.BlurBehind,
            AccentFlags = 2
        };
        ApplyAccentPolicy(hwnd, policy);
    }

    public static void DisableAcrylic(IntPtr hwnd)
    {
        ApplyAccentPolicy(hwnd, new AccentPolicy { AccentState = AccentState.Disabled });
    }

    private static void ApplyAccentPolicy(IntPtr hwnd, AccentPolicy policy)
    {
        var size = Marshal.SizeOf<AccentPolicy>();
        var ptr = Marshal.AllocHGlobal(size);
        try
        {
            Marshal.StructureToPtr(policy, ptr, false);
            var data = new WindowCompositionAttributeData
            {
                Attribute = WcaAccentPolicy,
                Data = ptr,
                SizeOfData = size
            };
            SetWindowCompositionAttribute(hwnd, ref data);
        }
        finally
        {
            Marshal.FreeHGlobal(ptr);
        }
    }

    public static void UseImmersiveDarkMode(IntPtr hwnd, bool dark = true)
    {
        var enabled = dark ? 1 : 0;
        DwmSetWindowAttribute(hwnd, 20, ref enabled, sizeof(int));
    }

    public static void RoundCorners(IntPtr hwnd)
    {
        var preference = 2; // DWMWCP_ROUND
        DwmSetWindowAttribute(hwnd, 33, ref preference, sizeof(int));
    }

    public static void SetBackdrop(IntPtr hwnd, int backdrop)
    {
        var value = backdrop;
        DwmSetWindowAttribute(hwnd, 38, ref value, sizeof(int));
    }
}
