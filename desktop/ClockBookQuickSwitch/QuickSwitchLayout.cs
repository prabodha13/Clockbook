using System.Globalization;

namespace ClockBookQuickSwitch;

// Values are measured in device pixels by the form. Keep the sizing and wrapping
// rules independent of WinForms so the Windows build can exercise them directly.
internal static class QuickSwitchLayout
{
    internal static int TimerHeight(int compact, int expanded, bool running, bool refreshing, bool wasExpanded)
        => running || (refreshing && wasExpanded) ? expanded : compact;

    internal static int RowHeight(int twoTitleLines, int detail, int gap, int padding, int minimum)
        => Math.Min(255, Math.Max(minimum, twoTitleLines + detail + gap + padding));

    // Reserve at most two title lines; the renderer ellipsizes the second line.
    // Use text elements rather than UTF-16 offsets so emoji and combined letters
    // are not split. The width predicate uses the actual scaled font.
    internal static (string First, string Second) WrapTitle(string text, Func<string, bool> fits)
    {
        text = text.Replace('\r', ' ').Replace('\n', ' ').Trim();
        if (text.Length == 0 || fits(text)) return (text, "");
        int[] starts = StringInfo.ParseCombiningCharacters(text);
        int lo = 0, hi = starts.Length - 1;
        while (lo < hi)
        {
            int mid = (lo + hi + 1) / 2;
            if (fits(text[..starts[mid]])) lo = mid;
            else hi = mid - 1;
        }
        if (lo == 0) return (text, "");
        int split = starts[lo];
        // Prefer a word boundary, but break an oversized first word if necessary.
        int wordBoundary = -1;
        for (int i = lo - 1; i > 0; i--)
            if (char.IsWhiteSpace(text[starts[i]])) { wordBoundary = starts[i]; break; }
        // When the next character is whitespace, leave the whole fitting line intact.
        if (!char.IsWhiteSpace(text[split]) && wordBoundary >= split / 2 && wordBoundary > 0) split = wordBoundary;
        return (text[..split].TrimEnd(), text[split..].TrimStart());
    }

    internal static string TimeLabel(long elapsed)
    {
        long minutes = Math.Max(0, elapsed) / 60;
        return minutes >= 60 ? $"{minutes / 60}h {minutes % 60:00}m" : $"{minutes}m";
    }
}
