using System.Runtime.InteropServices;

namespace WorkdayDesktop;

internal static class WindowRestore
{
    private const int RestoreCommand = 9; // SW_RESTORE

    // Setting WindowState = Normal would bring a minimized full-screen window back at its normal size;
    // SW_RESTORE returns it to the size it had before it was minimized.
    public static void Raise(Form form)
    {
        if (form.WindowState == FormWindowState.Minimized)
        {
            ShowWindow(form.Handle, RestoreCommand);
        }

        form.Activate();
        form.BringToFront();
    }

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr windowHandle, int command);
}
