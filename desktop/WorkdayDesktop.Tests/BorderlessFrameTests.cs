using System.Drawing;

namespace WorkdayDesktop.Tests;

public class BorderlessFrameTests
{
    [Theory]
    [InlineData(2, 100, 10)]
    [InlineData(398, 100, 11)]
    [InlineData(200, 2, 12)]
    [InlineData(200, 298, 15)]
    [InlineData(2, 2, 13)]
    [InlineData(398, 298, 17)]
    [InlineData(200, 100, 0)]
    public void HitTest_ReturnsEdgeOrCorner_InsideTheGrip(int x, int y, int expected)
    {
        Assert.Equal(expected, BorderlessFrame.HitTest(new Point(x, y), new Size(400, 300), 6));
    }

    [Fact]
    public void MaximizedPlacement_IsTheWorkArea_WhenTheTaskbarIsAtTheBottom()
    {
        var monitor = new Rectangle(0, 0, 1920, 1080);
        var workArea = new Rectangle(0, 0, 1920, 1040);

        Assert.Equal(new Rectangle(0, 0, 1920, 1040), BorderlessFrame.MaximizedPlacement(monitor, workArea));
    }

    [Fact]
    public void MaximizedPlacement_IsRelativeToItsMonitor_WhenTheTaskbarIsOnTheLeftOfASecondMonitor()
    {
        var monitor = new Rectangle(1920, -200, 2560, 1440);
        var workArea = new Rectangle(1982, -200, 2498, 1440);

        Assert.Equal(new Rectangle(62, 0, 2498, 1440), BorderlessFrame.MaximizedPlacement(monitor, workArea));
    }

    [Fact]
    public void ClampToWorkArea_CutsTheOverhangPastTheTaskbar()
    {
        var overhanging = new Rectangle(-8, -8, 1936, 1056);
        var workArea = new Rectangle(0, 0, 1920, 1040);

        Assert.Equal(workArea, BorderlessFrame.ClampToWorkArea(overhanging, workArea));
    }

    [Fact]
    public void ClampToWorkArea_LeavesARectangleInsideTheWorkAreaUnchanged()
    {
        var workArea = new Rectangle(0, 40, 1920, 1040);

        Assert.Equal(workArea, BorderlessFrame.ClampToWorkArea(workArea, workArea));
    }
}
