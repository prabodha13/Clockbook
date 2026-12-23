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

// Static skeletons match the card/list geometry. No animation timer means
// the placeholders cannot introduce recurring flashes or resize repaint work.
internal sealed class LoadingSkeleton : Control
{
    readonly bool current;
    int rowHeight=64;
    internal LoadingSkeleton(bool currentTimer)
    {
        current=currentTimer;
        Dock=DockStyle.Fill;
        Visible=false;
        TabStop=false;
        BackColor=current ? Palette.TimerSurface : Palette.Background;
        AccessibleName=current ? "Loading current timer" : "Loading tasks";
        SetStyle(ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer |
            ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw,true);
        SetStyle(ControlStyles.Selectable,false);
    }
    internal void SetRowHeight(int height)
    {
        if(rowHeight==height) return;
        rowHeight=Math.Max(1,height);
        Invalidate();
    }
    int D(int logical) => Math.Max(1,(int)Math.Round(logical*DeviceDpi/96.0));
    void Bar(Graphics g,Brush brush,int x,int y,int w,int h)
    {
        if(w<2 || h<2 || x<0 || y<0 || x+w>Width || y+ h>Height) return;
        using var path=Palette.Rounded(new Rectangle(x,y,w,h),D(4));
        g.FillPath(brush,path);
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        var g=e.Graphics;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        using var primary=new SolidBrush(current ? Color.FromArgb(66,88,78) : Color.FromArgb(59,69,76));
        using var secondary=new SolidBrush(current ? Color.FromArgb(57,76,67) : Color.FromArgb(48,57,63));
        if(current)
        {
            int right=Math.Min(D(130),Width/3);
            int left=Math.Max(1,Width-right-D(22));
            int center=Height/2;
            Bar(g,secondary,0,D(3),Math.Min(left,D(95)),D(10));
            Bar(g,primary,0,center-D(6),left*4/5,D(14));
            Bar(g,secondary,0,Height-D(15),left/2,D(10));
            Bar(g,primary,Width-right,Math.Max(0,D(6)),right,D(19));
            Bar(g,secondary,Width-right,Math.Max(0,Height-D(32)),right,D(28));
            return;
        }
        int pad=D(12), textX=D(31);
        int endWidth=Math.Min(D(80),Width/5);
        int textWidth=Math.Max(0,Width-textX-endWidth-pad-D(16));
        for(int i=0;i<Math.Min(6,Math.Max(1,Height/rowHeight));i++)
        {
            int top=i*rowHeight;
            int mid=top+rowHeight/2;
            Bar(g,secondary,pad,mid-D(4),D(8),D(8));
            Bar(g,primary,textX,mid-D(14),textWidth*(i%3==1?3:4)/5,D(12));
            Bar(g,secondary,textX,mid+D(4),textWidth*(i%2==0?2:3)/5,D(10));
            Bar(g,secondary,Width-pad-endWidth,mid-D(5),endWidth,D(10));
            if(top+rowHeight-1<Height)
            {
                using var pen=new Pen(Palette.Divider);
                g.DrawLine(pen,pad,top+rowHeight-1,Math.Max(pad,Width-pad),top+rowHeight-1);
            }
        }
    }
}

// A preview contains only a thin accent border, never task or timer data.
// It is an owned, non-activating tool window and cannot take keyboard focus.
internal sealed class ResizeOutline : Form
{
    int thickness;
    internal ResizeOutline()
    {
        FormBorderStyle=FormBorderStyle.None;
        StartPosition=FormStartPosition.Manual;
        ShowInTaskbar=false;
        TopMost=true;
        BackColor=Palette.Accent;
        AutoScaleMode=AutoScaleMode.None;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint |
            ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw,true);
    }
    protected override bool ShowWithoutActivation => true;
    protected override CreateParams CreateParams
    {
        get {
            var cp=base.CreateParams;
            cp.ExStyle|=0x08000000|0x00000080|0x00000020; // no activate, tool window, transparent
            return cp;
        }
    }
    protected override void WndProc(ref Message m)
    {
        if(m.Msg==0x0084) { m.Result=(IntPtr)(-1); return; } // HTTRANSPARENT
        base.WndProc(ref m);
    }
    internal void SetTarget(Rectangle target,int border)
    {
        if(Bounds==target && thickness==border) return;
        if(Size!=target.Size || thickness!=border) {
            thickness=border;
            var ring=new Region(new Rectangle(Point.Empty,target.Size));
            if(target.Width>border*2 && target.Height>border*2)
                ring.Exclude(new Rectangle(border,border,target.Width-border*2,target.Height-border*2));
            var old=Region;
            Region=ring;
            old?.Dispose();
        }
        Bounds=target;
    }
}
