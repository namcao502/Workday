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
    public void MaximizedRegion_StopsAtTheTaskbar_WhenTheTaskbarIsAtTheBottom()
    {
        var window = Rectangle.FromLTRB(-8, -8, 1928, 1048);
        var workArea = new Rectangle(0, 0, 1920, 1040);

        Assert.Equal(new Rectangle(8, 8, 1920, 1040), BorderlessFrame.MaximizedRegion(window, workArea));
    }

    [Fact]
    public void MaximizedRegion_IsInWindowCoordinates_WhenTheTaskbarIsOnTheLeftOfASecondMonitor()
    {
        var workArea = new Rectangle(1982, -200, 2498, 1440);
        var window = Rectangle.FromLTRB(1974, -208, 4488, 1248);

        Assert.Equal(new Rectangle(8, 8, 2498, 1440), BorderlessFrame.MaximizedRegion(window, workArea));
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
