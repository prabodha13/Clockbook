using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace ClockBookQuickSwitch;

internal static class Palette
{
    internal static readonly Color Background = Color.FromArgb(32,36,40);
    internal static readonly Color Surface = Color.FromArgb(41,48,54);
    internal static readonly Color TimerSurface = Color.FromArgb(41,58,52);
    internal static readonly Color Text = Color.FromArgb(242,245,247);
    internal static readonly Color Muted = Color.FromArgb(183,193,201);
    internal static readonly Color Border = Color.FromArgb(82,92,100);
    internal static readonly Color Divider = Color.FromArgb(59,68,75);
    internal static readonly Color Accent = Color.FromArgb(108,221,165);
    internal static readonly Color Primary = Color.FromArgb(36,112,77);
    internal static readonly Color Selected = Color.FromArgb(42,65,55);
    internal static readonly Color Disabled = Color.FromArgb(53,61,67);

    internal static GraphicsPath Rounded(Rectangle rect, int radius)
    {
        var path = new GraphicsPath();
        if (rect.Width <= 0 || rect.Height <= 0) return path;
        int diameter = Math.Min(Math.Min(rect.Width,rect.Height),Math.Max(0,radius*2));
        if (diameter <= 1) { path.AddRectangle(rect); return path; }
        path.AddArc(rect.X,rect.Y,diameter,diameter,180,90);
        path.AddArc(rect.Right-diameter,rect.Y,diameter,diameter,270,90);
        path.AddArc(rect.Right-diameter,rect.Bottom-diameter,diameter,diameter,0,90);
        path.AddArc(rect.X,rect.Bottom-diameter,diameter,diameter,90,90);
        path.CloseFigure();
        return path;
    }

    internal static void DrawSurface(Graphics g, Rectangle bounds, int radius, Color fill, Color border)
    {
        if (bounds.Width < 2 || bounds.Height < 2) return;
        var previous = g.SmoothingMode;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using var path = Rounded(new Rectangle(bounds.X,bounds.Y,bounds.Width-1,bounds.Height-1),radius);
        using var brush = new SolidBrush(fill);
        using var pen = new Pen(border);
        g.FillPath(brush,path);
        g.DrawPath(pen,path);
        g.SmoothingMode = previous;
    }
}

// Keep native Buttons for keyboard activation, accessibility and tab order.
// Only the painting changes; no timer or protocol code lives here.
internal sealed class PaletteButton : Button
{
    bool hovering, pressing;
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool Primary { get; set; }
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool Quiet { get; set; }
    internal PaletteButton()
    {
        FlatStyle = FlatStyle.Flat;
        FlatAppearance.BorderSize = 0;
        SetStyle(ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw, true);
        Font = new Font("Segoe UI Semibold",10);
        ForeColor = Palette.Text;
        BackColor = Palette.Background;
        UseVisualStyleBackColor = false;
        Cursor = Cursors.Hand;
    }
    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hovering=true; Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovering=false; pressing=false; Invalidate(); }
    protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); pressing=e.Button==MouseButtons.Left; Invalidate(); }
    protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); pressing=false; Invalidate(); }
    protected override void OnEnabledChanged(EventArgs e) { base.OnEnabledChanged(e); Invalidate(); }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); pressing=false; Invalidate(); }
    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(BackColor);
        Color fill = !Enabled ? Palette.Disabled : Primary ? Palette.Primary : Quiet ? BackColor : Palette.Surface;
        if (Enabled && (hovering || pressing)) fill = ControlPaint.Light(fill, pressing ? .07f : .14f);
        Color stroke = Focused && Enabled ? Palette.Accent : Quiet && !hovering ? fill : Primary && Enabled ? fill : Palette.Border;
        Palette.DrawSurface(e.Graphics,ClientRectangle,Math.Max(4,DeviceDpi*8/96),fill,stroke);
        var bounds = Rectangle.Inflate(ClientRectangle,-Math.Max(4,DeviceDpi*7/96),-1);
        if (bounds.Width > 0 && bounds.Height > 0)
            TextRenderer.DrawText(e.Graphics,Text,Font,bounds,Enabled ? Palette.Text : Palette.Muted,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }
}

internal sealed class PaletteSurface : Panel
{
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Color Fill { get; set; } = Palette.Surface;
    [Browsable(false)]
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Color Stroke { get; set; } = Palette.Border;
    internal PaletteSurface()
    {
        BackColor = Palette.Background;
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw, true);
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        Palette.DrawSurface(e.Graphics,ClientRectangle,Math.Max(4,DeviceDpi*10/96),Fill,Stroke);
        base.OnPaint(e);
    }
}

// Buffer the containers as well as the individual painted cards, so moving
// rows and footer controls during a resize does not expose stale paint strips.
internal sealed class BufferedPanel : Panel
{
    internal BufferedPanel() => SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw,true);
}

internal sealed class BufferedLayout : TableLayoutPanel
{
    internal BufferedLayout() => SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw,true);
}
