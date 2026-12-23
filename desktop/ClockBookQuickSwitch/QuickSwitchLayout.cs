using System.Globalization;
using System.Drawing;

namespace ClockBookQuickSwitch;

// Values are measured in device pixels by the form. Keep the sizing and wrapping
// rules independent of WinForms so the Windows build can exercise them directly.
internal static class QuickSwitchLayout
{
    internal static int TimerHeight(int compact, int expanded, bool running, bool refreshing, bool wasExpanded)
        => running || (refreshing && wasExpanded) ? expanded : compact;

    // Only render placeholders for initial loads or unresolved searches with
    // no existing rows. An empty but confirmed result remains an empty state.
    internal static bool ShowTaskSkeleton(bool connected,bool initial,bool hasRows,bool searching)
        => connected && !hasRows && (initial || searching);

    internal static int RowHeight(int twoTitleLines, int detail, int gap, int padding, int minimum)
        => Math.Min(255, Math.Max(minimum, twoTitleLines + detail + gap + padding));

    // Compact to at most six visible rows; an empty list still reserves one
    // comfortable message row. Manual window bounds are managed by the form.
    internal static int FitHeight(int fixedHeight,int rowHeight,int count,int minimum,int maximum)
        => Math.Clamp(fixedHeight+Math.Clamp(count,1,6)*rowHeight,minimum,maximum);

    // Edge identifiers use familiar Windows hit-test values, but are used
    // only within the client area, not passed to the native frame.
    internal static int ResizeHit(int x,int y,int width,int height,int edge)
    {
        if(x<0||y<0||x>=width||y>=height) return 0;
        bool left=x<edge,right=x>=width-edge,top=y<edge,bottom=y>=height-edge;
        return top&&left?13:top&&right?14:bottom&&left?16:bottom&&right?17:left?10:right?11:top?12:bottom?15:0;
    }

    // Anchor the opposite edge while resizing. Never shrink below the
    // layout minimum or grow past the monitor work area.
    internal static Rectangle ResizeBounds(Rectangle original,int edge,int dx,int dy,Size minimum,Rectangle work)
    {
        int l=original.Left,r=original.Right,t=original.Top,b=original.Bottom;
        if(edge is 10 or 13 or 16) l=Math.Clamp(l+dx,Math.Min(work.Left,r-minimum.Width),r-minimum.Width);
        if(edge is 11 or 14 or 17) r=Math.Clamp(r+dx,l+minimum.Width,Math.Max(work.Right,l+minimum.Width));
        if(edge is 12 or 13 or 14) t=Math.Clamp(t+dy,Math.Min(work.Top,b-minimum.Height),b-minimum.Height);
        if(edge is 15 or 16 or 17) b=Math.Clamp(b+dy,t+minimum.Height,Math.Max(work.Bottom,t+minimum.Height));
        return Rectangle.FromLTRB(l,t,r,b);
    }

    internal static Point ClampLocation(Point point,Size size,Rectangle work)
        => new(Math.Clamp(point.X,work.Left,Math.Max(work.Left,work.Right-size.Width)),
            Math.Clamp(point.Y,work.Top,Math.Max(work.Top,work.Bottom-size.Height)));

    internal static string ClockLabel(long elapsed)
    {
        elapsed=Math.Max(0,elapsed);
        return $"{elapsed/3600:00}:{elapsed/60%60:00}:{elapsed%60:00}";
    }

    // Status-sensitive wording only. The existing Act/RefreshIntent guards
    // remain the sole path through which the selected task can change a timer.
    internal static string ActionLabel(string status,bool blocked,bool switching)
        => blocked?"Action unavailable":status=="running"?"Pause task":switching?"Switch task":status=="paused"?"Resume task":"Start task";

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
