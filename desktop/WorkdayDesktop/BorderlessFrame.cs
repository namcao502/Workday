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
    private const int WmGetMinMaxInfo = 0x0024;
    private const uint MonitorDefaultToNearest = 2;

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MinMaxInfo
    {
        public NativePoint Reserved;
        public NativePoint MaxSize;
        public NativePoint MaxPosition;
        public NativePoint MinTrackSize;
        public NativePoint MaxTrackSize;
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

    // Runs after DefWindowProc filled WM_GETMINMAXINFO: maximize to the work area of the window's own monitor,
    // not 8px past every edge, so no frame band lands on the taskbar.
    public static void FitMaximizedToWorkArea(ref Message message)
    {
        if (message.Msg != WmGetMinMaxInfo)
        {
            return;
        }

        var monitorInfo = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfo(MonitorFromWindow(message.HWnd, MonitorDefaultToNearest), ref monitorInfo))
        {
            return;
        }

        var placement = MaximizedPlacement(ToRectangle(monitorInfo.Monitor), ToRectangle(monitorInfo.WorkArea));
        var minMaxInfo = Marshal.PtrToStructure<MinMaxInfo>(message.LParam);
        minMaxInfo.MaxPosition = new NativePoint { X = placement.X, Y = placement.Y };
        minMaxInfo.MaxSize = new NativePoint { X = placement.Width, Y = placement.Height };
        minMaxInfo.MaxTrackSize = new NativePoint
        {
            X = Math.Max(minMaxInfo.MaxTrackSize.X, placement.Width),
            Y = Math.Max(minMaxInfo.MaxTrackSize.Y, placement.Height),
        };
        Marshal.StructureToPtr(minMaxInfo, message.LParam, false);
    }

    // MINMAXINFO wants the maximized position relative to the monitor's top-left corner.
    public static Rectangle MaximizedPlacement(Rectangle monitor, Rectangle workArea)
    {
        return new Rectangle(workArea.X - monitor.X, workArea.Y - monitor.Y, workArea.Width, workArea.Height);
    }

    public static Rectangle ClampToWorkArea(Rectangle rectangle, Rectangle workArea)
    {
        return Rectangle.Intersect(rectangle, workArea);
    }

    // Backstop for a maximize that skipped WM_GETMINMAXINFO: keep the client inside its monitor's work area.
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
