namespace WorkdayDesktop.Tests;

public class WindowRestoreTests
{
    [Fact]
    public void Raise_BringsAMinimizedMaximizedWindowBackMaximized()
    {
        var restoredState = RunOnStaThread(() =>
        {
            using var form = new Form();
            form.Show();
            form.WindowState = FormWindowState.Maximized;
            form.WindowState = FormWindowState.Minimized;

            WindowRestore.Raise(form);
            return form.WindowState;
        });

        Assert.Equal(FormWindowState.Maximized, restoredState);
    }

    [Fact]
    public void Raise_BringsAMinimizedNormalWindowBackNormal()
    {
        var restoredState = RunOnStaThread(() =>
        {
            using var form = new Form();
            form.Show();
            form.WindowState = FormWindowState.Minimized;

            WindowRestore.Raise(form);
            return form.WindowState;
        });

        Assert.Equal(FormWindowState.Normal, restoredState);
    }

    private static FormWindowState RunOnStaThread(Func<FormWindowState> action)
    {
        var result = FormWindowState.Minimized;
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                result = action();
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        if (failure != null)
        {
            throw failure;
        }

        return result;
    }
}
