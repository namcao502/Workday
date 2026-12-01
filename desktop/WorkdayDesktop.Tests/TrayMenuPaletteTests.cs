using System.Drawing;

namespace WorkdayDesktop.Tests;

// The tray menu follows the client's paper theme (packages/client/src/styles/app.css).
public class TrayMenuPaletteTests
{
    [Fact]
    public void For_Light_IsThePaperCardWithItsHairlinesAndInk()
    {
        var palette = TrayMenuPalette.For("light");

        Assert.Equal("#FDFCF9", Hex(palette.Background));
        Assert.Equal("#D1CFC5", Hex(palette.Border));
        Assert.Equal("#F0EEE6", Hex(palette.Hover));
        Assert.Equal("#141413", Hex(palette.Text));
        Assert.Equal("#57564F", Hex(palette.TextDisabled));
        Assert.Equal("#E8E6DC", Hex(palette.Divider));
    }

    [Fact]
    public void For_Dark_IsTheWarmCharcoalPaper()
    {
        var palette = TrayMenuPalette.For("dark");

        Assert.Equal("#262624", Hex(palette.Background));
        Assert.Equal("#4A4945", Hex(palette.Border));
        Assert.Equal("#30302E", Hex(palette.Hover));
        Assert.Equal("#FAF9F5", Hex(palette.Text));
        Assert.Equal("#AFACA4", Hex(palette.TextDisabled));
        Assert.Equal("#3A3936", Hex(palette.Divider));
    }

    private static string Hex(Color color)
    {
        return $"#{color.R:X2}{color.G:X2}{color.B:X2}";
    }
}
