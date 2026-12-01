using System.Runtime.InteropServices;

namespace WorkdayDesktop;

// The Win32 side of a window with no native caption that keeps its resize border, snap and shadow.
internal static class BorderlessFrame
{
    private const int WmNcCalcSize = 0x0083;
    private const int WmNcHitTest = 0x0084;
    private const int HitLeft = 10;
    private const int HitRight = 11;
    private const int HitTop = 12;
    private const int HitTopLeft = 13;
    private const int HitTopRight = 14;
    private const int HitBottom = 15;
    private const int HitBottomLeft = 16;
    private const int HitBottomRight = 17;
    private const int WmWindowPosChanged = 0x0047;
    private const uint MonitorDefaultToNearest = 2;
    private const int RegionError = 0;

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public NativeRect Monitor;
        public NativeRect WorkArea;
        public uint Flags;
    }

    [DllImport("user32.dll")]
    private static extern bool IsZoomed(IntPtr windowHandle);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr windowHandle, uint flags);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromRect(ref NativeRect rectangle, uint flags);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool GetMonitorInfo(IntPtr monitorHandle, ref MonitorInfo monitorInfo);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr windowHandle, out NativeRect rectangle);

    [DllImport("user32.dll")]
    private static extern int GetWindowRgnBox(IntPtr windowHandle, out NativeRect rectangle);

    // On success the window owns the region, so it is never deleted here.
    [DllImport("user32.dll")]
    private static extern int SetWindowRgn(IntPtr windowHandle, IntPtr region, bool isRedraw);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr gdiObject);

    // Returns true when the message was handled and message.Result is set.
    public static bool TryHandle(ref Message message, Form form, int gripThickness)
    {
        if (message.Msg == WmNcCalcSize && message.WParam != IntPtr.Zero)
        {
            ClampMaximizedClientToWorkArea(message.LParam, form);
            message.Result = IntPtr.Zero;
            return true;
        }

        if (message.Msg == WmNcHitTest && !IsZoomed(form.Handle))
        {
            var screenPoint = new Point(unchecked((short)(long)message.LParam), unchecked((short)((long)message.LParam >> 16)));
            var hit = HitTest(form.PointToClient(screenPoint), form.ClientSize, gripThickness);
            if (hit != 0)
            {
                message.Result = (IntPtr)hit;
                return true;
            }
        }

        return false;
    }

    public static int HitTest(Point clientPoint, Size clientSize, int gripThickness)
    {
        var isLeft = clientPoint.X < gripThickness;
        var isRight = clientPoint.X >= clientSize.Width - gripThickness;
        var isTop = clientPoint.Y < gripThickness;
        var isBottom = clientPoint.Y >= clientSize.Height - gripThickness;

        if (isTop && isLeft)
        {
            return HitTopLeft;
        }

        if (isTop && isRight)
        {
            return HitTopRight;
        }

        if (isBottom && isLeft)
        {
            return HitBottomLeft;
        }

        if (isBottom && isRight)
        {
            return HitBottomRight;
        }

        if (isLeft)
        {
            return HitLeft;
        }

        if (isRight)
        {
            return HitRight;
        }

        if (isTop)
        {
            return HitTop;
        }

        return isBottom ? HitBottom : 0;
    }

    // Windows keeps a maximized captioned window 8px past every monitor edge (it overrides MINMAXINFO and SetWindowPos),
    // and the bottom band paints over the taskbar. A window region clips painting and hit-testing to the work area.
    public static void ClipMaximizedToWorkArea(ref Message message)
    {
        if (message.Msg != WmWindowPosChanged)
        {
            return;
        }

        var windowHandle = message.HWnd;
        var hasRegion = GetWindowRgnBox(windowHandle, out var currentBox) != RegionError;
        if (!IsZoomed(windowHandle))
        {
            if (hasRegion)
            {
                SetWindowRgn(windowHandle, IntPtr.Zero, true);
            }

            return;
        }

        var monitorInfo = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetWindowRect(windowHandle, out var windowRectangle) ||
            !GetMonitorInfo(MonitorFromWindow(windowHandle, MonitorDefaultToNearest), ref monitorInfo))
        {
            return;
        }

        var region = MaximizedRegion(ToRectangle(windowRectangle), ToRectangle(monitorInfo.WorkArea));
        // SetWindowRgn sends WM_WINDOWPOSCHANGED again; an unchanged region ends that loop.
        if (region.IsEmpty || (hasRegion && ToRectangle(currentBox) == region))
        {
            return;
        }

        var regionHandle = CreateRectRgn(region.Left, region.Top, region.Right, region.Bottom);
        if (SetWindowRgn(windowHandle, regionHandle, true) == 0)
        {
            DeleteObject(regionHandle);
        }
    }

    // The work area in window coordinates (relative to the window's top-left corner), as SetWindowRgn wants it.
    public static Rectangle MaximizedRegion(Rectangle window, Rectangle workArea)
    {
        var visible = Rectangle.Intersect(window, workArea);
        visible.Offset(-window.X, -window.Y);
        return visible;
    }

    public static Rectangle ClampToWorkArea(Rectangle rectangle, Rectangle workArea)
    {
        return Rectangle.Intersect(rectangle, workArea);
    }

    // The maximized client is the window's monitor work area, which also covers a taskbar on any edge.
    private static void ClampMaximizedClientToWorkArea(IntPtr parametersPointer, Form form)
    {
        if (!IsZoomed(form.Handle))
        {
            return;
        }

        var proposed = Marshal.PtrToStructure<NativeRect>(parametersPointer);
        var monitorInfo = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfo(MonitorFromRect(ref proposed, MonitorDefaultToNearest), ref monitorInfo))
        {
            return;
        }

        var clamped = ClampToWorkArea(ToRectangle(proposed), ToRectangle(monitorInfo.WorkArea));
        if (clamped.IsEmpty)
        {
            return;
        }

        var client = new NativeRect { Left = clamped.Left, Top = clamped.Top, Right = clamped.Right, Bottom = clamped.Bottom };
        Marshal.StructureToPtr(client, parametersPointer, false);
    }

    private static Rectangle ToRectangle(NativeRect rectangle)
    {
        return Rectangle.FromLTRB(rectangle.Left, rectangle.Top, rectangle.Right, rectangle.Bottom);
    }
}
