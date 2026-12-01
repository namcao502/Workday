namespace WorkdayDesktop;

internal sealed record TrayMenuPalette(Color Background, Color Border, Color Hover, Color Text, Color TextDisabled, Color Divider)
{
    // The client's paper theme (app.css): the card, its strong ring, the fill on hover, ink and muted ink.
    private static readonly TrayMenuPalette Light = new(
        ColorTranslator.FromHtml("#fdfcf9"),
        ColorTranslator.FromHtml("#d1cfc5"),
        ColorTranslator.FromHtml("#f0eee6"),
        ColorTranslator.FromHtml("#141413"),
        ColorTranslator.FromHtml("#57564f"),
        ColorTranslator.FromHtml("#e8e6dc"));

    private static readonly TrayMenuPalette Dark = new(
        ColorTranslator.FromHtml("#262624"),
        ColorTranslator.FromHtml("#4a4945"),
        ColorTranslator.FromHtml("#30302e"),
        ColorTranslator.FromHtml("#faf9f5"),
        ColorTranslator.FromHtml("#afaca4"),
        ColorTranslator.FromHtml("#3a3936"));

    public static TrayMenuPalette For(string theme)
    {
        return theme == "dark" ? Dark : Light;
    }
}
