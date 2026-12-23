using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ClockBookQuickSwitch;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        using var unique = new Mutex(true, @"Local\ClockBookQuickSwitch-v1", out bool first);
        if (!first) return;
        ApplicationConfiguration.Initialize();
        Application.Run(new Companion());
    }
}

internal sealed record Preferences(int X = -1, int Y = -1, uint Modifiers = 3, int Key = 32, int Width = 600, int Height = 470, bool AutoFit = true);

internal sealed class Companion : Form
{
    // The pairing/settings dialogs retain their existing native appearance.
    static readonly Color Cream = Color.FromArgb(245, 246, 241), Green = Color.FromArgb(36, 92, 67), Ink = Color.FromArgb(28, 35, 32), Muted = Color.FromArgb(91, 102, 95), Line = Color.FromArgb(219, 223, 213);
    readonly Bridge bridge = new();
    readonly NotifyIcon tray;
    readonly Icon? appIcon;
    readonly BufferedLayout layout = new() { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 7, Margin = System.Windows.Forms.Padding.Empty };
    readonly BufferedPanel title = new() { Dock = DockStyle.Fill, Margin = System.Windows.Forms.Padding.Empty };
    readonly Label caption = new() { Text = "◷  Quick Switch", Dock = DockStyle.Fill, Font = new Font("Segoe UI Semibold", 14), ForeColor = Palette.Text, TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true };
    readonly Label connection = new() { AccessibleName = "ClockBook connection state", Text = "● Disconnected", Dock = DockStyle.Right, ForeColor = Palette.Muted, Font = new Font("Segoe UI",9), TextAlign = ContentAlignment.MiddleRight };
    readonly PaletteButton close = new() { Text = "×", Dock = DockStyle.Right, Quiet = true, AccessibleName = "Hide Quick Switch", TabStop = false };
    readonly PaletteSurface currently = new() { Dock = DockStyle.Fill, Fill = Palette.TimerSurface, Stroke = Palette.Divider, Margin = System.Windows.Forms.Padding.Empty };
    readonly LoadingSkeleton currentSkeleton = new(true);
    readonly BufferedPanel trackingText = new() { Dock = DockStyle.Fill, BackColor = Color.Transparent };
    readonly Label trackingCaption = new() { Text = "NOW TRACKING", Dock = DockStyle.Top, Font = new Font("Segoe UI Semibold",9), ForeColor = Palette.Accent, BackColor = Color.Transparent };
    readonly Label tracking = new() { AutoEllipsis = true, Dock = DockStyle.Fill, Font = new Font("Segoe UI Semibold",11), ForeColor = Palette.Text, BackColor = Color.Transparent, TextAlign = ContentAlignment.MiddleLeft };
    readonly Label trackingDetail = new() { AutoEllipsis = true, Dock = DockStyle.Bottom, Font = new Font("Segoe UI",9), ForeColor = Palette.Muted, BackColor = Color.Transparent, TextAlign = ContentAlignment.MiddleLeft };
    readonly BufferedPanel timerColumn = new() { Dock = DockStyle.Right, BackColor = Color.Transparent };
    readonly Label timerDisplay = new() { AccessibleName = "Elapsed current task time", Dock = DockStyle.Top, Font = new Font("Consolas",17,FontStyle.Bold), ForeColor = Palette.Text, TextAlign = ContentAlignment.MiddleCenter, BackColor = Color.Transparent };
    readonly PaletteButton pause = new() { Text = "Ⅱ  Pause", Dock = DockStyle.Bottom, Enabled = false, BackColor = Palette.TimerSurface, AccessibleName = "Pause current timer" };
    readonly PaletteSurface searchPanel = new() { Dock = DockStyle.Fill, Margin = System.Windows.Forms.Padding.Empty };
    readonly TextBox search = new() { PlaceholderText = "Search client or task…", Font = new Font("Segoe UI",11), MaxLength = 160, BorderStyle = BorderStyle.None, BackColor = Palette.Surface, ForeColor = Palette.Text };
    readonly PaletteButton searchKey = new() { Text = "Ctrl+K", Quiet = true, BackColor = Palette.Surface, TabStop = false, AccessibleName = "Focus search" };
    readonly Label section = new() { Text = "YOUR TASKS", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, ForeColor = Palette.Muted, Font = new Font("Segoe UI Semibold",9), Margin = System.Windows.Forms.Padding.Empty };
    readonly BufferedPanel resultsHost = new() { Dock = DockStyle.Fill, Margin = System.Windows.Forms.Padding.Empty };
    readonly ListBox results = new() { Dock = DockStyle.Fill, DrawMode = DrawMode.OwnerDrawFixed, IntegralHeight = false, BorderStyle = BorderStyle.None, BackColor = Palette.Background, ForeColor = Palette.Text, Font = new Font("Segoe UI",10), Margin = System.Windows.Forms.Padding.Empty };
    readonly LoadingSkeleton taskSkeleton = new(false);
    readonly Label emptyState = new() { Dock = DockStyle.Fill, Text = "Connect to ClockBook to see your tasks", ForeColor = Palette.Muted, Font = new Font("Segoe UI",10), TextAlign = ContentAlignment.MiddleCenter, AutoEllipsis = true };
    readonly Label message = new() { Dock = DockStyle.Fill, ForeColor = Palette.Muted, Font = new Font("Segoe UI",9), TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true, Margin = System.Windows.Forms.Padding.Empty };
    readonly BufferedPanel footer = new() { Dock = DockStyle.Fill, Margin = System.Windows.Forms.Padding.Empty };
    readonly PaletteButton action = new() { Text = "Hide window", Dock = DockStyle.Right, Primary = true };
    readonly Label help = new() { Text = "↑ ↓ Navigate   ·   Enter Confirm\r\nEsc Hide", Dock = DockStyle.Fill, ForeColor = Palette.Muted, Font = new Font("Segoe UI",9), TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true, Margin = System.Windows.Forms.Padding.Empty };
    readonly Font rowTitleFont = new("Segoe UI Semibold",10);
    readonly Font rowDetailFont = new("Segoe UI",9);
    readonly ToolTip rowTip = new() { InitialDelay = 500, ReshowDelay = 200, AutoPopDelay = 10000 };
    readonly ToolTip controlsTip = new();
    // The entire window is client-drawn. Resize and move using mouse capture
    // rather than creating a second, conflicting Windows nonclient frame.
    int windowGesture; // -1 = header, 0 = none, 10–17 = resize edges/corners
    Point gestureOrigin;
    Rectangle gestureBounds, gestureWork, normalBounds;
    ResizeOutline? resizeOutline;
    bool headerDragged, expandedWindow;
    int normalDpi;
    int latestUnfilteredCount = -1;
    const TextFormatFlags RowTextFlags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine;
    int compactTrackingHeight, expandedTrackingHeight;
    bool trackingExpanded, initialLoading;
    bool IsInitialLoading => initialLoading && bridge.Connected && !sessionLocked;
    string hoverTip = "";

    string serviceMessage = "";
    int uiDpi = 96;
    bool applyingLayout;
    bool updateBusy, dialogOpen;
    DateTime nextUpdate = DateTime.UtcNow.AddSeconds(20), pairingUntil;
    readonly System.Windows.Forms.Timer timer = new() { Interval = 500 };
    readonly string prefPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ClockBookQuickSwitch", "preferences.json");
    Preferences prefs;
    TaskRow? running;
    DateTime snapshotAt, deadline, lastRead, confirmedUntil;
    RefreshIntent? queued;
    bool awaitingRefresh, hideRegistered, sessionLocked, awaitingQuery, updatingRows;
    string? pending, previousTaskId;
    bool pendingAction, dirty, registered, bridgeReady, exited, startup = true;
    IntPtr previousWindow;
    const int HotkeyId = 77, HideHotkeyId = 78;
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool RedrawWindow(IntPtr h, IntPtr rect, IntPtr region, uint flags);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attribute, ref int value, int size);

    // Do not reintroduce WS_THICKFRAME on a borderless form: DWM and the
    // WinForms client layout must agree about exactly where painting begins.
    protected override CreateParams CreateParams
    {
        get
        {
            var cp=base.CreateParams;
            cp.Style&=~(0x00040000|0x00C00000); // no WS_THICKFRAME or WS_CAPTION
            cp.ExStyle|=0x00000080; cp.ExStyle&=~0x00040000; // tool window, no taskbar/Alt-Tab tile
            // Whole-window compositing can hold up the entire HWND tree
            // during geometry changes. Keep local control double buffering.
            cp.ExStyle&=~0x02000000; // no WS_EX_COMPOSITED
            return cp;
        }
    }
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try {
            int dark=1, corner=2, border=unchecked((int)0xFFFFFFFE); // no extra DWM border
            if (DwmSetWindowAttribute(Handle,20,ref dark,sizeof(int)) != 0)
                DwmSetWindowAttribute(Handle,19,ref dark,sizeof(int));
            DwmSetWindowAttribute(Handle,33,ref corner,sizeof(int));
            DwmSetWindowAttribute(Handle,34,ref border,sizeof(int));
        } catch (DllNotFoundException) {} catch (EntryPointNotFoundException) {}
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using var pen = new Pen(Palette.Border,Math.Max(1,D(1)));
        if (ClientSize.Width > 1 && ClientSize.Height > 1)
            e.Graphics.DrawRectangle(pen,0,0,ClientSize.Width-1,ClientSize.Height-1);
    }
    public Companion()
    {
        prefs = LoadPreferences();
        AutoScaleMode = AutoScaleMode.None; // All pixel dimensions below share one DPI scale.
        Text = "ClockBook Quick Switch"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; MaximizeBox = false; MinimizeBox = false;
        TopMost = true; StartPosition = FormStartPosition.Manual; ClientSize = new Size(600, 470);
        BackColor = Palette.Background; ForeColor = Palette.Text; Font = new Font("Segoe UI", 10); KeyPreview = true; DoubleBuffered = true;
        SetStyle(ControlStyles.ResizeRedraw | ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint,true);
        appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (appIcon != null) Icon = appIcon;
        title.Controls.Add(caption); title.Controls.Add(connection); title.Controls.Add(close);
        void DragHeader(object? sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) BeginWindowGesture(-1); }
        caption.MouseDown += DragHeader; connection.MouseDown += DragHeader; title.MouseDown += DragHeader;
        controlsTip.SetToolTip(caption,"Click to expand or restore · drag to move");
        controlsTip.SetToolTip(connection,"Click to expand or restore · drag to move");
        close.Click += (_,_) => HideWindow();
        controlsTip.SetToolTip(close,"Hide Quick Switch");
        controlsTip.SetToolTip(help,"Up/down to navigate · Enter to confirm · Esc to hide");
        trackingText.Controls.Add(tracking); trackingText.Controls.Add(trackingDetail); trackingText.Controls.Add(trackingCaption);
        timerColumn.Controls.Add(timerDisplay); timerColumn.Controls.Add(pause);
        currently.Controls.Add(trackingText); currently.Controls.Add(timerColumn); currently.Controls.Add(currentSkeleton);
        controlsTip.SetToolTip(tracking,"");
        searchPanel.Controls.Add(search); searchPanel.Controls.Add(searchKey);
        searchPanel.Resize += (_,_) => LayoutSearch();
        searchPanel.Paint += (_,e) => DrawSearchIcon(e.Graphics);
        searchKey.Click += (_,_) => search.Focus();
        search.GotFocus += (_,_) => { searchPanel.Stroke = Palette.Accent; searchPanel.Invalidate(); };
        search.LostFocus += (_,_) => { searchPanel.Stroke = Palette.Border; searchPanel.Invalidate(); };
        resultsHost.Controls.Add(results); resultsHost.Controls.Add(emptyState); resultsHost.Controls.Add(taskSkeleton);
        footer.Controls.Add(help); footer.Controls.Add(action);
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        for (int i=0; i<7; i++) layout.RowStyles.Add(new RowStyle(i==4 ? SizeType.Percent : SizeType.Absolute,i==4 ? 100 : 1));
        Control[] children = {title,currently,searchPanel,section,resultsHost,message,footer};
        for (int i=0;i<children.Length;i++) layout.Controls.Add(children[i],0,i);
        Controls.Add(layout);
        search.AccessibleName = "Search client or task"; results.AccessibleName = "Eligible tasks";
        searchPanel.TabIndex=0; search.TabIndex=0; resultsHost.TabIndex=1; results.TabIndex=0; footer.TabIndex=2; action.TabIndex=0; currently.TabIndex=3; timerColumn.TabIndex=0; pause.TabIndex=0; title.TabIndex=4;
        results.DrawItem += DrawRow; results.SelectedIndexChanged += (_, _) => { if (!updatingRows) UpdateButtons(); };
        results.MouseMove += (_, e) => UpdateRowTip(e.Location);
        results.MouseLeave += (_, _) => ClearRowTip();
        results.MouseWheel += (_, _) => ClearRowTip();
        results.DoubleClick += (_, _) => Act(results.SelectedItem as TaskRow);
        action.Click += (_, _) => ConfirmSelection(); pause.Click += (_, _) => Act(running,true);
        search.TextChanged += (_, _) => { dirty = true; awaitingQuery = true; queued = null; UpdateButtons(); };
        var menu = new ContextMenuStrip();
        // Initialise before the menu callbacks capture the field; publish only once populated.
        tray = new NotifyIcon { Icon = appIcon ?? SystemIcons.Application, Text = "ClockBook Quick Switch", ContextMenuStrip = menu, Visible = false };
        menu.Items.Add("Pair browser", null, (_, _) => Pair());
        menu.Items.Add("Quick Switch", null, (_, _) => ShowWindow());
        var hideItem = menu.Items.Add("Hide Quick Switch", null, (_, _) => HideWindow());
        menu.Items.Add("Change shortcut", null, (_, _) => Configure());
        menu.Items.Add("Fit Quick Switch to tasks", null, (_, _) => {
            prefs = prefs with {AutoFit=true}; FitResults(); Save();
        });
        menu.Items.Add("Disconnect", null, (_, _) => bridge.Disconnect());
        menu.Items.Add("Forget remembered browser", null, (_, _) => {
            try { bridge.ForgetDevice(); tray.ShowBalloonTip(4000,"ClockBook Quick Switch","Remembered browser removed.",ToolTipIcon.Info); }
            catch { tray.ShowBalloonTip(5000,"ClockBook Quick Switch","Could not remove device trust. Contact IT.",ToolTipIcon.Warning); }
        });
        menu.Items.Add("Check for updates", null, (_, _) => { nextUpdate = DateTime.UtcNow; CheckUpdate(true); });
        menu.Items.Add("Exit", null, (_, _) => { exited = true; Close(); });
        tray.Visible = true;
        tray.DoubleClick += (_, _) => ShowWindow();
        bridge.Message += raw => Ui(() => Receive(raw));
        bridge.Disconnected += () => Ui(() => { bool uncertain = pendingAction, confirmed = awaitingRefresh; Clear(); if (Visible && !message.Text.StartsWith("Timer update", StringComparison.Ordinal)) SetMessage(confirmed ? "Timer update confirmed. Current timer unavailable; check ClockBook." : uncertain ? "Timer update not confirmed. Check ClockBook before retrying." : "Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray."); });
        SystemEvents.SessionSwitch += SessionChanged;
        SystemEvents.PowerModeChanged += PowerChanged;
        timer.Tick += (_, _) => Tick(); timer.Start();
        _ = Handle;
        ApplyDpiLayout(DeviceDpi, Screen.FromHandle(Handle).WorkingArea);
        DpiChanged += (_, e) => { if (!IsDisposed) BeginInvoke(() => {
            if(windowGesture!=0) {
                // Do not save device-pixel sizes against the old DPI during
                // the monitor transition. Reapply saved logical dimensions.
                applyingLayout=true;
                EndWindowGesture(false);
                applyingLayout=false;
            }
            ApplyDpiLayout(e.DeviceDpiNew, Screen.FromHandle(Handle).WorkingArea);
            if(Visible) Save();
        }); };
        registered = RegisterHotKey(Handle, HotkeyId, prefs.Modifiers | 0x4000, (uint)prefs.Key);
        if (!registered) tray.ShowBalloonTip(5000, "ClockBook Quick Switch", "Shortcut unavailable. Choose another shortcut from the tray.", ToolTipIcon.Warning);
        hideRegistered = RegisterHotKey(Handle, HideHotkeyId, 3 | 0x4000, (uint)Keys.X);
        if (hideRegistered) {
            hideItem.Text = "Hide Quick Switch (Ctrl + Alt + X)";
            help.Text = "↑ ↓ Navigate   ·   Enter Confirm\r\nCtrl+Alt+X Hide";
            controlsTip.SetToolTip(help,"Up/down to navigate · Enter to confirm · Esc or Ctrl+Alt+X to hide");
        }
        StartBridge();
    }
    static void StyleButton(Button button, bool primary)
    {
        button.FlatStyle = FlatStyle.Flat; button.FlatAppearance.BorderColor = Line;
        button.FlatAppearance.BorderSize = primary ? 0 : 1;
        button.BackColor = primary ? Green : Color.White;
        button.ForeColor = primary ? Color.White : Green;
        button.Font = new Font("Segoe UI Semibold", 10);
        button.UseVisualStyleBackColor = false;
    }
    int D(int logical) => Math.Max(1,(int)Math.Round(logical * uiDpi / 96.0));
    void LayoutSearch()
    {
        int keyWidth=D(64), pad=D(10), iconWidth=D(37);
        int h=Math.Max(1,search.PreferredHeight);
        search.SetBounds(iconWidth,Math.Max(0,(searchPanel.Height-h)/2),Math.Max(1,searchPanel.Width-iconWidth-keyWidth-pad*2),h);
        searchKey.SetBounds(Math.Max(iconWidth,searchPanel.Width-keyWidth-pad),Math.Max(0,(searchPanel.Height-D(27))/2),keyWidth,D(27));
    }
    void DrawSearchIcon(Graphics g)
    {
        int size=D(12), x=D(13), y=(searchPanel.Height-size)/2-D(1);
        using var pen = new Pen(Palette.Muted,Math.Max(1,D(2)));
        var old=g.SmoothingMode;g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        g.DrawEllipse(pen,x,y,size,size);
        g.DrawLine(pen,x+size-D(1),y+size-D(1),x+size+D(4),y+size+D(4));
        g.SmoothingMode=old;
    }
    void ApplyDpiLayout(int dpi, Rectangle work)
    {
        uiDpi = Math.Max(96,dpi);
        applyingLayout = true; SuspendLayout(); layout.SuspendLayout();
        using var g = CreateGraphics();
        int line = TextRenderer.MeasureText(g,"Ag",Font).Height;
        int detail = TextRenderer.MeasureText(g,"Ag",rowDetailFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        int titleLine = TextRenderer.MeasureText(g,"Ag",rowTitleFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        int trackingLine = TextRenderer.MeasureText(g,"Ag",tracking.Font).Height;
        int header = TextRenderer.MeasureText(g,"Ag",caption.Font).Height;
        Padding = new Padding(D(14));
        compactTrackingHeight = Math.Max(D(42),trackingLine+D(20));
        expandedTrackingHeight = Math.Max(D(110),trackingLine*2+detail*2+D(24));
        int timerHeight = QuickSwitchLayout.TimerHeight(compactTrackingHeight,expandedTrackingHeight,running!=null || IsInitialLoading,awaitingRefresh,trackingExpanded);
        trackingExpanded = timerHeight == expandedTrackingHeight;
        int[] heights = {Math.Max(D(40),header+D(10)),timerHeight+D(8),
            Math.Max(D(46),search.PreferredHeight+D(20))+D(6),Math.Max(D(25),detail+D(8)),
            0,Math.Max(D(34),detail*2+D(4)),Math.Max(D(44),detail*2+D(10))};
        for(int i=0;i<heights.Length;i++) if(i!=4) layout.RowStyles[i].Height=heights[i];
        title.Padding=new Padding(0,0,0,D(6)); caption.Padding=new Padding(D(2),0,0,0);
        close.Width=D(33); connection.Width=Math.Max(D(115),TextRenderer.MeasureText(g,"● Disconnected",connection.Font).Width+D(10));
        connection.Padding=new Padding(0,0,D(8),0);
        currently.Margin=new Padding(0,0,0,D(8)); currently.Padding=new Padding(D(12),D(8),D(12),D(8));
        trackingCaption.Height=Math.Max(D(18),detail); trackingDetail.Height=Math.Max(D(19),detail); trackingText.Padding=new Padding(0,0,D(8),0);
        timerColumn.Width=Math.Max(D(145),TextRenderer.MeasureText(g,"00:00:00",timerDisplay.Font).Width+D(16));
        timerDisplay.Height=Math.Max(D(36),TextRenderer.MeasureText(g,"00:00:00",timerDisplay.Font).Height+D(4));
        pause.Height=D(36); searchPanel.Margin=new Padding(0,0,0,D(6));
        action.Width=Math.Max(D(148),TextRenderer.MeasureText(g,"Action unavailable",action.Font).Width+D(18));
        footer.Padding=new Padding(0,D(4),0,0); help.Padding=new Padding(0,0,D(8),0);
        results.ItemHeight=QuickSwitchLayout.RowHeight(titleLine*2,detail,D(3),D(14),D(64));
        taskSkeleton.SetRowHeight(results.ItemHeight);
        int fixedHeight=heights.Sum()+Padding.Vertical+expandedTrackingHeight-timerHeight;
        int chromeW=Width-ClientSize.Width,chromeH=Height-ClientSize.Height;
        int availableW=Math.Max(1,work.Width-D(12)-chromeW),availableH=Math.Max(1,work.Height-D(12)-chromeH);
        int minW=Math.Min(availableW,Math.Max(D(460),TextRenderer.MeasureText(g,caption.Text,caption.Font).Width+connection.Width+close.Width+Padding.Horizontal+D(12)));
        int minH=Math.Min(availableH,fixedHeight+results.ItemHeight);
        MinimumSize=Size.Empty;
        // Expanded windows must not briefly shrink to stored normal dimensions
        // during a DPI/monitor change before being laid out at full size again.
        if(!expandedWindow)
            ClientSize=new Size(Math.Clamp(D(Math.Clamp(prefs.Width,420,3000)),minW,availableW),
                Math.Clamp(D(Math.Clamp(prefs.Height,350,3000)),minH,availableH));
        MinimumSize=new Size(minW+chromeW,minH+chromeH);
        layout.ResumeLayout(true); ResumeLayout(true); LayoutSearch();
        if(expandedWindow) ApplyWindowBounds(work);
        else if(Visible) Location=ClampLocation(Location,work);
        applyingLayout=false;
        FitResults();
        results.Invalidate(); Invalidate();
    }
    void FitResults()
    {
        if (!Visible || applyingLayout || windowGesture!=0 || expandedWindow || !prefs.AutoFit || latestUnfilteredCount < 0 || !string.IsNullOrWhiteSpace(search.Text)) return;
        int fixedHeight = Padding.Vertical + layout.RowStyles.Cast<RowStyle>().Where(r=>r.SizeType==SizeType.Absolute).Sum(r=>(int)r.Height);
        var work=Screen.FromHandle(Handle).WorkingArea;
        int chromeH=Height-ClientSize.Height;
        int min=Math.Max(1,MinimumSize.Height-chromeH);
        int max=Math.Max(min,work.Height-D(12)-chromeH);
        int target=QuickSwitchLayout.FitHeight(fixedHeight,results.ItemHeight,latestUnfilteredCount,min,max);
        if (ClientSize.Height==target) return;
        applyingLayout=true;
        try {
            var size=new Size(Width,target+chromeH);
            ApplyWindowBounds(new Rectangle(QuickSwitchLayout.ClampLocation(Location,size,work),size));
        } finally { applyingLayout=false; }
    }
    int EdgeAt(Point p) => expandedWindow ? 0 :
        QuickSwitchLayout.ResizeHit(p.X,p.Y,ClientSize.Width,ClientSize.Height,D(8));
    static Cursor ResizeCursor(int edge) => edge switch {
        10 or 11 => Cursors.SizeWE, 12 or 15 => Cursors.SizeNS,
        13 or 17 => Cursors.SizeNWSE, 14 or 16 => Cursors.SizeNESW, _ => Cursors.Default
    };
    void BeginWindowGesture(int edge)
    {
        if(windowGesture!=0 || edge==0) return;
        windowGesture=edge;
        gestureOrigin=Cursor.Position;
        gestureBounds=Bounds;
        gestureWork=Screen.FromHandle(Handle).WorkingArea;
        headerDragged=false;
        ClearRowTip();
        Capture=true;
        if(edge>0) Cursor=ResizeCursor(edge);
    }
    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if(e.Button==MouseButtons.Left) BeginWindowGesture(EdgeAt(e.Location));
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if(windowGesture==0) { Cursor=ResizeCursor(EdgeAt(e.Location)); return; }
        Point p=Cursor.Position;
        int dx=p.X-gestureOrigin.X,dy=p.Y-gestureOrigin.Y;
        if(windowGesture==-1)
        {
            if(!headerDragged && Math.Abs(dx)<Math.Max(1,SystemInformation.DragSize.Width/2)
                && Math.Abs(dy)<Math.Max(1,SystemInformation.DragSize.Height/2)) return;
            headerDragged=true;
            if(!expandedWindow) Location=new Point(gestureBounds.X+dx,gestureBounds.Y+dy);
            return;
        }
        Rectangle next=QuickSwitchLayout.ResizeBounds(gestureBounds,windowGesture,dx,dy,MinimumSize,gestureWork);
        if(next==gestureBounds) {
            CloseResizeOutline();
            return;
        }
        // Preview the target size with a lightweight, non-activating ring.
        // The real window and its native children are not resized repeatedly.
        if(resizeOutline==null) {
            var preview=new ResizeOutline();
            resizeOutline=preview;
            preview.SetTarget(next,D(2));
            preview.Show(this);
        }
        else resizeOutline.SetTarget(next,D(2));
    }
    protected override void OnMouseUp(MouseEventArgs e)
    {
        if(e.Button==MouseButtons.Left && windowGesture!=0) EndWindowGesture(true);
        base.OnMouseUp(e);
    }
    protected override void OnMouseCaptureChanged(EventArgs e)
    {
        base.OnMouseCaptureChanged(e);
        if(!Capture && windowGesture!=0) EndWindowGesture(false);
    }
    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if(windowGesture==0) Cursor=Cursors.Default;
    }
    void CloseResizeOutline()
    {
        var outline=resizeOutline;
        resizeOutline=null;
        outline?.Dispose();
    }
    void EndWindowGesture(bool released)
    {
        if(windowGesture==0) return;
        int gesture=windowGesture;
        bool toggle=released && gesture==-1 && !headerDragged;
        // Commit the final pointer position only on a deliberate release.
        // Losing capture, locking, or hiding cancels an unfinished resize.
        Rectangle target=gestureBounds;
        if(released && gesture>0) {
            Point p=Cursor.Position;
            target=QuickSwitchLayout.ResizeBounds(gestureBounds,gesture,p.X-gestureOrigin.X,
                p.Y-gestureOrigin.Y,MinimumSize,gestureWork);
        }
        windowGesture=0;
        Capture=false;
        Cursor=Cursors.Default;
        if(released && gesture>0 && target!=Bounds) {
            prefs=prefs with {AutoFit=false};
            try { ApplyWindowBounds(target); }
            finally { CloseResizeOutline(); }
        }
        else CloseResizeOutline();
        if(gesture==-1 && headerDragged && !expandedWindow)
            Location=ClampLocation(Location,Screen.FromHandle(Handle).WorkingArea);
        if(toggle) ToggleExpandedWindow();
        else if(Visible && !applyingLayout) Save();
    }
    // One geometry change and one layout pass. Paint the final HWND tree
    // synchronously, including the native list, so exposed screen areas
    // cannot be left displaying stale fragments until the next timer tick.
    void ApplyWindowBounds(Rectangle target)
    {
        if(Bounds==target) return;
        SuspendLayout();
        layout.SuspendLayout();
        try { Bounds=target; }
        finally {
            try { ResumeLayout(true); }
            finally { layout.ResumeLayout(true); }
        }
        if(Visible && IsHandleCreated) {
            const uint invalidate=0x0001, erase=0x0004, allChildren=0x0080, updateNow=0x0100;
            if(!RedrawWindow(Handle,IntPtr.Zero,IntPtr.Zero,invalidate|erase|allChildren|updateNow)) {
                Invalidate(true);
                Update();
            }
        }
    }
    void ToggleExpandedWindow()
    {
        if(expandedWindow) { RestoreWindowSize(); return; }
        normalBounds=Bounds; normalDpi=uiDpi;
        expandedWindow=true;
        ApplyWindowBounds(Screen.FromHandle(Handle).WorkingArea);
    }
    void RestoreWindowSize()
    {
        if(!expandedWindow) return;
        expandedWindow=false;
        var work=Screen.FromHandle(Handle).WorkingArea;
        int w=Math.Clamp((int)Math.Round(normalBounds.Width*(double)uiDpi/normalDpi),MinimumSize.Width,Math.Max(MinimumSize.Width,work.Width));
        int h=Math.Clamp((int)Math.Round(normalBounds.Height*(double)uiDpi/normalDpi),MinimumSize.Height,Math.Max(MinimumSize.Height,work.Height));
        var size=new Size(w,h);
        ApplyWindowBounds(new Rectangle(QuickSwitchLayout.ClampLocation(normalBounds.Location,size,work),size));
        Save();
    }
    Point ClampLocation(Point point, Rectangle work) => QuickSwitchLayout.ClampLocation(point,Size,work);
    protected override void SetVisibleCore(bool value)
    {
        if (startup && value) { startup = false; base.SetVisibleCore(false); return; }
        base.SetVisibleCore(value);
    }
    async void StartBridge()
    {
        try { await bridge.Start(); bridgeReady = true; }
        catch { Ui(() => tray.ShowBalloonTip(5000,"ClockBook Quick Switch","Local connection unavailable. Close other companion instances.",ToolTipIcon.Warning)); }
    }
    void Ui(Action work) { if (!IsDisposed && IsHandleCreated) try { BeginInvoke(work); } catch (InvalidOperationException) {} }
    void SessionChanged(object? s, SessionSwitchEventArgs e)
    {
        if (e.Reason == SessionSwitchReason.SessionLock)
        {
            bridge.SetLocked(true);
            Ui(() =>
            {
                sessionLocked = true;
                bool uncertain = pendingAction;
                if (uncertain) bridge.Disconnect();
                if (Visible) HideWindow(true);
                else { Clear(); _ = bridge.ClearSnapshot(); }
                foreach (Form dialog in Application.OpenForms.Cast<Form>().Where(f=>f!=this).ToArray()) dialog.Close();
            });
        }
        else if (e.Reason == SessionSwitchReason.SessionUnlock)
            Ui(() => { bridge.SetLocked(false); sessionLocked = false; });
        else if (e.Reason == SessionSwitchReason.SessionLogoff)
        {
            bridge.SetLocked(true);
            Ui(() => { sessionLocked = true; bridge.Disconnect(); HideWindow(true); });
        }
    }
    void PowerChanged(object? s, PowerModeChangedEventArgs e) { if (e.Mode == PowerModes.Suspend) Ui(() => { bridge.Disconnect(); HideWindow(true); }); }
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x0312 && !dialogOpen)
        {
            if (m.WParam.ToInt32() == HotkeyId) { if (Visible) HideWindow(); else ShowWindow(); }
            else if (m.WParam.ToInt32() == HideHotkeyId && Visible) HideWindow();
        }
        base.WndProc(ref m);
    }
    protected override bool ProcessCmdKey(ref Message msg, Keys key)
    {
        if (key == Keys.Escape) { HideWindow(); return true; }
        if (key == (Keys.Control | Keys.K)) { search.Focus(); search.SelectAll(); return true; }
        if ((search.Focused || results.Focused) && (key == Keys.Up || key == Keys.Down))
        {
            ClearRowTip();
            if (results.Items.Count > 0) results.SelectedIndex = Math.Clamp(results.SelectedIndex + (key == Keys.Up ? -1 : 1), 0, results.Items.Count - 1);
            return true;
        }
        if ((search.Focused || results.Focused) && key == Keys.Enter) { if (results.SelectedItem != null || CanChoose) ConfirmSelection(); return true; }
        return base.ProcessCmdKey(ref msg, key);
    }
    void ShowWindow()
    {
        if (sessionLocked) return;
        if (Visible) { Activate(); return; }
        previousWindow = GetForegroundWindow();
        Clear(); latestUnfilteredCount=-1; search.Text = "";
        var screen = Screen.FromHandle(previousWindow);
        var point = new Point(prefs.X,prefs.Y);
        var savedScreen = prefs.X == -1 && prefs.Y == -1 ? null : Screen.AllScreens.FirstOrDefault(s => s.WorkingArea.Contains(point));
        if (savedScreen == null)
            point = new Point(screen.WorkingArea.Left + (screen.WorkingArea.Width - Width) / 2, screen.WorkingArea.Top + (screen.WorkingArea.Height - Height) / 3);
        // Set the first visual state before the form becomes visible, avoiding
        // a flash of the empty or no-timer state while the first snapshot loads.
        initialLoading=bridge.Connected;
        SetMessage(initialLoading ? "Loading your tasks…" :
            "Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray.");
        UpdateTracking(); UpdateButtons();
        Location = point; Show(); ApplyDpiLayout(DeviceDpi,(savedScreen ?? Screen.FromHandle(Handle)).WorkingArea); Activate(); search.Focus();
        if (bridge.Connected) RequestRead(true);
        else {
            initialLoading=false;
            SetMessage("Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray.");
            UpdateTracking(); UpdateButtons();
        }
    }
    void HideWindow(bool force = false)
    {
        if (pendingAction && !force) { SetMessage("Waiting for ClockBook to confirm the timer update…"); return; }
        if (!Visible) return;
        EndWindowGesture(false); RestoreWindowSize();
        Save(); Hide(); search.Text = ""; Clear(); _ = bridge.ClearSnapshot();
        if (!force && previousWindow != IntPtr.Zero && IsWindow(previousWindow)) SetForegroundWindow(previousWindow);
    }
    Form NewDialog(string titleText, int width, int height)
    {
        var target = Screen.FromPoint(Cursor.Position).WorkingArea;
        var dialog = new Form { Text = titleText, AutoScaleMode = AutoScaleMode.None,
            ClientSize = new Size(width,height), StartPosition = FormStartPosition.Manual,
            Location = new Point(target.Left+Math.Max(0,(target.Width-width)/2),target.Top+Math.Max(0,(target.Height-height)/2)),
            TopMost = true, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false,
            BackColor = Cream, ForeColor = Ink, Font = new Font("Segoe UI",10), Padding = new Padding(18) };
        if (appIcon != null) dialog.Icon = appIcon;
        return dialog;
    }
    static void PrepareDialog(Form dialog, int width, int height)
    {
        // Capture design pixels once, then recompute rather than accumulating DPI conversions.
        var children = new List<Control>();
        void Visit(Control parent) { foreach (Control child in parent.Controls) { children.Add(child); Visit(child); } }
        Visit(dialog);
        var original = children.Select(c => (control:c, margin:c.Margin, padding:c.Padding, height:c.Height, maximum:c.MaximumSize)).ToArray();
        var rows = children.OfType<TableLayoutPanel>().SelectMany(t => t.RowStyles.Cast<RowStyle>().Where(r=>r.SizeType==SizeType.Absolute).Select(r=>(style:r,height:r.Height))).ToArray();
        void Apply(int dpi)
        {
            int Scale(int n) => (int)Math.Round(n * Math.Max(96,dpi)/96.0);
            System.Windows.Forms.Padding P(System.Windows.Forms.Padding p) => new(Scale(p.Left),Scale(p.Top),Scale(p.Right),Scale(p.Bottom));
            var work=Screen.FromHandle(dialog.Handle).WorkingArea;
            dialog.SuspendLayout();
            dialog.Padding=new Padding(Scale(18));
            foreach(var d in original)
            {
                d.control.Margin=P(d.margin);d.control.Padding=P(d.padding);
                if(d.maximum.Width>0 || d.maximum.Height>0) d.control.MaximumSize=new Size(Scale(d.maximum.Width),Scale(d.maximum.Height));
                if(d.control is Button && d.control.Dock==DockStyle.Bottom) d.control.Height=Scale(d.height);
            }
            foreach(var row in rows) row.style.Height=Scale((int)row.height);
            dialog.ClientSize=new Size(Math.Min(Scale(width),Math.Max(1,work.Width-Scale(24))),Math.Min(Scale(height),Math.Max(1,work.Height-Scale(64))));
            dialog.Location=new Point(work.Left+Math.Max(0,(work.Width-dialog.Width)/2),work.Top+Math.Max(0,(work.Height-dialog.Height)/2));
            dialog.ResumeLayout(true);
        }
        _=dialog.Handle; Apply(dialog.DeviceDpi);
        dialog.DpiChanged += (_,e)=>{if(!dialog.IsDisposed) dialog.BeginInvoke(()=>Apply(e.DeviceDpiNew));};
    }
    void Pair()
    {
        if (sessionLocked) return;
        if (!bridgeReady) { MessageBox.Show("The local companion connection is unavailable."); return; }
        HideWindow(true);
        string code;
        try { code = bridge.NewCode(); } catch (InvalidOperationException) { return; }
        pairingUntil = DateTime.UtcNow.AddMinutes(2);
        using var dialog = NewDialog("Connect to ClockBook",460,250);
        var panel = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 5 };
        panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        panel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        panel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        panel.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        panel.RowStyles.Add(new RowStyle(SizeType.Absolute,42));
        panel.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        var heading = new Label { Text = "One-time pairing code", AutoSize = true, Font = new Font("Segoe UI Semibold",14), ForeColor = Green, Margin = new Padding(0,0,0,8) };
        var text = new Label { Text = "Open Quick Switch in ClockBook, then paste the code and connect.", AutoSize = true, MaximumSize = new Size(410,0), ForeColor = Muted, Margin = new Padding(0,0,0,12) };
        var input = new TextBox { Text = code, ReadOnly = true, Dock = DockStyle.Fill, Multiline = true, WordWrap = true, Font = new Font("Consolas",10), BorderStyle = BorderStyle.FixedSingle, BackColor = Color.White, Margin = new Padding(0,0,0,10) };
        var copy = new Button { Text = "Copy pairing code", Dock = DockStyle.Fill, Margin = new Padding(0,0,0,4) };
        StyleButton(copy,true);
        var expiry = new Label { Text = "Expires after 2 minutes. Use only in ClockBook.", AutoSize = true, ForeColor = Muted, Margin = new Padding(0,4,0,0) };
        copy.Click += (_, _) => { try { Clipboard.SetText(code); dialog.Close(); } catch {input.SelectAll();input.Focus();} };
        panel.Controls.Add(heading,0,0); panel.Controls.Add(text,0,1); panel.Controls.Add(input,0,2); panel.Controls.Add(copy,0,3); panel.Controls.Add(expiry,0,4);
        dialog.Controls.Add(panel); dialog.AcceptButton=copy; PrepareDialog(dialog,460,250); dialogOpen = true; try { dialog.ShowDialog(); } finally { dialogOpen = false; }
    }
    void Configure()
    {
        using var dialog = NewDialog("Change keyboard shortcut",380,220);
        var modifiers = new ComboBox { Dock = DockStyle.Top, DropDownStyle = ComboBoxStyle.DropDownList };
        modifiers.Items.AddRange(new object[]{"Ctrl + Alt", "Ctrl + Shift", "Alt + Shift", "Ctrl + Alt + Shift"});
        uint[] masks = {3,6,5,7}; modifiers.SelectedIndex = Math.Max(0,Array.IndexOf(masks,prefs.Modifiers));
        var keys = new ComboBox { Dock = DockStyle.Top, DropDownStyle = ComboBoxStyle.DropDownList };
        keys.Items.AddRange(new object[]{"Space","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12","Q","W","E","R","T","S","D","F","G","H","J","K","L"});
        keys.SelectedItem = ((Keys)prefs.Key).ToString(); if(keys.SelectedIndex < 0) keys.SelectedIndex = 0;
        var save = new Button { Text = "Save shortcut", Dock = DockStyle.Bottom, Height = 42 };
        StyleButton(save,true);
        save.Click += (_, _) => {
            uint mask = masks[modifiers.SelectedIndex]; int key = (int)Enum.Parse<Keys>(keys.Text);
            if (registered) UnregisterHotKey(Handle, HotkeyId);
            if (!RegisterHotKey(Handle, HotkeyId, mask | 0x4000, (uint)key)) {
                registered = RegisterHotKey(Handle, HotkeyId, prefs.Modifiers | 0x4000, (uint)prefs.Key);
                MessageBox.Show(dialog, "This shortcut is already in use. Choose another."); return;
            }
            registered = true; prefs = prefs with {Modifiers=mask,Key=key}; Save(); dialog.Close();
        };
        var settings = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 5 };
        settings.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        settings.RowStyles.Add(new RowStyle(SizeType.AutoSize)); settings.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        settings.RowStyles.Add(new RowStyle(SizeType.AutoSize)); settings.RowStyles.Add(new RowStyle(SizeType.AutoSize)); settings.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        settings.Controls.Add(new Label {Text="Modifier keys",AutoSize=true,ForeColor=Muted},0,0);
        settings.Controls.Add(modifiers,0,1); settings.Controls.Add(new Label {Text="Shortcut key",AutoSize=true,ForeColor=Muted},0,2);
        settings.Controls.Add(keys,0,3); settings.Controls.Add(save,0,4); save.Dock=DockStyle.Bottom; dialog.Controls.Add(settings); dialog.AcceptButton=save; PrepareDialog(dialog,380,220); dialogOpen = true; try { dialog.ShowDialog(); } finally { dialogOpen = false; }
    }
    Preferences LoadPreferences() { try { return JsonSerializer.Deserialize<Preferences>(File.ReadAllText(prefPath)) ?? new(); } catch { return new(); } }
    void Save()
    {
        string tmp = prefPath + ".tmp";
        try
        {
            if (Visible && !applyingLayout && !expandedWindow) prefs = prefs with {X=Left,Y=Top,Width=(int)Math.Round(ClientSize.Width*96.0/uiDpi),Height=prefs.AutoFit ? prefs.Height : (int)Math.Round(ClientSize.Height*96.0/uiDpi)};
            Directory.CreateDirectory(Path.GetDirectoryName(prefPath)!);
            File.WriteAllText(tmp,JsonSerializer.Serialize(prefs));
            File.Move(tmp,prefPath,true);
        }
        catch { try { File.Delete(tmp); } catch {} }
    }
    void SetMessage(string value)
    {
        serviceMessage=value; message.Text=value; UpdateEmptyState();
        if(!bridge.Connected && results.Items.Count==0) { latestUnfilteredCount=0; FitResults(); }
    }
    void UpdateEmptyState()
    {
        bool none=results.Items.Count==0;
        bool loading=QuickSwitchLayout.ShowTaskSkeleton(bridge.Connected && !sessionLocked,IsInitialLoading,!none,awaitingQuery);
        // Explicitly set child visibility even when the form is hidden:
        // Control.Visible otherwise reports the inherited hidden state.
        results.Visible=!loading;
        emptyState.Visible=none && !loading;
        taskSkeleton.Visible=loading;
        if(loading) {
            if(resultsHost.Controls.GetChildIndex(taskSkeleton)!=0) taskSkeleton.BringToFront();
            return;
        }
        if(!none) return;
        if(resultsHost.Controls.GetChildIndex(emptyState)!=0) emptyState.BringToFront();
        emptyState.Text = !bridge.Connected ? "Connect to ClockBook to see your tasks" :
            serviceMessage=="No matching eligible tasks." ? (string.IsNullOrWhiteSpace(search.Text) ? "No other eligible tasks today" : "No tasks match your search") :
            (awaitingQuery || serviceMessage.StartsWith("Loading",StringComparison.Ordinal)) ? "Loading your tasks…" : "No tasks available";
    }
    void ConfirmSelection()
    {
        if(results.SelectedItem is TaskRow row) Act(row);
        else if(!pendingAction) HideWindow();
    }
    void UpdateSelectionMessage()
    {
        bool normal = serviceMessage == "Search results" || serviceMessage == "Recent tasks and work planned for today";
        string next = normal && results.SelectedItem is TaskRow {blocked:true} row ? row.reason :
            normal && DateTime.UtcNow < confirmedUntil ? "Timer updated. Current timer shown above." : serviceMessage;
        if (next=="No matching eligible tasks." && results.Items.Count==0) next="";
        if (message.Text != next) message.Text = next;
    }
    void Clear()
    {
        pending = null; pendingAction = false; queued = null; awaitingRefresh = false; awaitingQuery = false; initialLoading=false;
        snapshotAt = default; confirmedUntil = default; latestUnfilteredCount=-1;
        ClearRowTip();
        running = null; previousTaskId = null; results.Items.Clear(); dirty = false; UpdateTracking(); UpdateButtons();
    }
    // A passive read must not change the appearance of the action buttons.
    // Actual writes, outdated searches and expired snapshots are still blocked.
    bool CanChoose => !sessionLocked && !pendingAction && queued == null && !awaitingRefresh && !awaitingQuery && !dirty &&
        bridge.Connected && (DateTime.UtcNow-snapshotAt).TotalSeconds < 9;
    void UpdateButtons()
    {
        bool available = CanChoose;
        bool canPause = available && running != null;
        bool canAct = available && results.SelectedItem is TaskRow {blocked:false};
        bool hasSelection = results.SelectedItem is TaskRow;
        if(pause.Enabled != canPause) pause.Enabled=canPause;
        bool actionEnabled=hasSelection ? canAct : !pendingAction;
        if(action.Enabled != actionEnabled) action.Enabled=actionEnabled;
        bool connected=bridge.Connected;
        string connectionText=connected ? "● Connected" : "● Disconnected";
        if(connection.Text!=connectionText) connection.Text=connectionText;
        Color connectionColor=connected?Palette.Accent:Palette.Muted;
        if(connection.ForeColor!=connectionColor) connection.ForeColor=connectionColor;
        string label=results.SelectedItem is TaskRow t ?
            QuickSwitchLayout.ActionLabel(t.status,t.blocked,running!=null && running.id!=t.id) : "Hide window";
        if(action.Text!=label) action.Text=label;
        UpdateTrackingLayout();
        UpdateSelectionMessage();
        UpdateEmptyState();
    }
    async void RequestRead(bool refresh)
    {
        if (sessionLocked || !Visible || pending != null || !bridge.Connected) return;
        dirty = false; string id = Guid.NewGuid().ToString("N"); pending = id; pendingAction = false;
        deadline = DateTime.UtcNow.AddSeconds(9); lastRead = DateTime.UtcNow;
        if(snapshotAt==default && !awaitingRefresh && !initialLoading) {
            initialLoading=true;
            SetMessage("Loading your tasks…");
            UpdateTracking();
        }
        UpdateButtons();
        if (!await bridge.Send(new {v=1,type="read",id,query=search.Text,refresh}) && pending == id) { Clear(); SetMessage("ClockBook is unavailable."); }
    }
    async void Act(TaskRow? row, bool pauseButton = false)
    {
        if (row == null || row.blocked || !CanChoose) return;
        if (pending != null)
        {
            queued = new RefreshIntent(row,running,pauseButton);
            SetMessage("Refreshing task before confirming…"); UpdateButtons();
            return;
        }
        string id = Guid.NewGuid().ToString("N"); pending = id; pendingAction = true; deadline = DateTime.UtcNow.AddSeconds(22);
        confirmedUntil = default; UpdateButtons(); SetMessage("Confirming timer update…");
        if (!await bridge.Send(new {v=1,type="act",id,task=row.id}) && pending == id) { Clear(); SetMessage("Timer update not confirmed. Check ClockBook."); }
    }
    void Receive(string raw)
    {
        if (sessionLocked || !Visible || pending == null) return;
        try
        {
            using var parsed = JsonDocument.Parse(raw); var m = parsed.RootElement;
            if (m.GetProperty("v").GetInt32() != 1 || m.GetProperty("id").GetString() != pending) return;
            string? type = m.GetProperty("type").GetString(); bool wasAction = pendingAction; pending = null; pendingAction = false;
            if (type == "success" && wasAction)
            {
                // Success acknowledges the write. Do not guess the resulting timer:
                // keep the window open and obtain a new authoritative snapshot.
                queued = null; snapshotAt = default; awaitingRefresh = true;
                running = null; SetMessage("Timer updated. Refreshing current timer…");
                UpdateTracking(); UpdateButtons(); RequestRead(true); return;
            }
            if (type == "error") {
                bool confirmed = awaitingRefresh;
                Clear(); SetMessage(confirmed ? "Timer update confirmed. Current timer unavailable; check ClockBook." :
                    m.GetProperty("message").GetString()?[..Math.Min(200,m.GetProperty("message").GetString()!.Length)] ?? "ClockBook is unavailable.");
                lastRead = DateTime.UtcNow; return;
            }
            if (type != "snapshot" || wasAction) { bridge.Disconnect(); return; }
            var newRows = m.GetProperty("rows").Deserialize<TaskRow[]>() ?? [];
            if (newRows.Length > 30 || newRows.Any(t => t.status is not ("todo" or "paused" or "running"))) { bridge.Disconnect(); return; }
            if (dirty) { queued = null; RequestRead(false); return; }
            var intent = queued; queued = null;
            string? oldPrevious = previousTaskId;
            previousTaskId = m.GetProperty("previous").GetString();
            string? selected = (results.SelectedItem as TaskRow)?.id ?? previousTaskId;
            running = m.GetProperty("running").Deserialize<TaskRow>();
            snapshotAt = DateTime.UtcNow; initialLoading=false;
            bool justConfirmed = awaitingRefresh; awaitingRefresh = false; awaitingQuery = false;
            if (justConfirmed) confirmedUntil = DateTime.UtcNow.AddSeconds(5);
            // Do not clear/reselect identical rows every few seconds. Preserve scroll
            // and selection when a real change requires a redraw.
            bool changed = !results.Items.Cast<TaskRow>().SequenceEqual(newRows);
            if (changed)
            {
                int scroll = results.TopIndex;
                ClearRowTip();
                updatingRows = true; results.BeginUpdate();
                try
                {
                    results.Items.Clear(); foreach (var row in newRows) results.Items.Add(row);
                    if (results.Items.Count > 0) {
                        var index = Array.FindIndex(newRows, x => x.id == selected);
                        results.SelectedIndex = index >= 0 ? index : Math.Max(0,Array.FindIndex(newRows, x=>!x.blocked));
                        if (index >= 0) results.TopIndex = Math.Clamp(scroll,0,results.Items.Count-1);
                    }
                }
                finally { results.EndUpdate(); updatingRows = false; }
            }
            else if (oldPrevious != previousTaskId) results.Invalidate();
            SetMessage(newRows.Length == 0 ? "No matching eligible tasks." : string.IsNullOrWhiteSpace(search.Text) ? "Recent tasks and work planned for today" : "Search results");
            UpdateTracking(); UpdateButtons();
            if (string.IsNullOrWhiteSpace(search.Text)) { latestUnfilteredCount=newRows.Length; FitResults(); }
            if (intent != null)
            {
                var target = intent.PauseButton ? running : results.SelectedItem as TaskRow;
                if (intent.Matches(target,running)) Act(target,intent.PauseButton);
                else SetMessage("Task changed while refreshing. Select it again.");
            }
        }
        catch { bridge.Disconnect(); }
    }
    void UpdateTracking()
    {
        bool loading=IsInitialLoading;
        bool active=running!=null && bridge.Connected && !awaitingRefresh;
        string name=awaitingRefresh ? "Refreshing current timer…" : !bridge.Connected ? "No timer available" : running?.name ?? "No timer running";
        string detail=active ? running!.client : "";
        string elapsed=active ? QuickSwitchLayout.ClockLabel(running!.elapsed+Math.Max(0,(long)(DateTime.UtcNow-snapshotAt).TotalSeconds)) : "";
        if(tracking.Text!=name || trackingDetail.Text!=detail) {
            tracking.Text=name; trackingDetail.Text=detail; controlsTip.SetToolTip(tracking,active?name+"\r\n"+detail:"");
        }
        if(timerDisplay.Text!=elapsed) timerDisplay.Text=elapsed;
        trackingCaption.Visible=active;
        trackingDetail.Visible=active;
        trackingText.Visible=!loading;
        timerColumn.Visible=active && !loading;
        currentSkeleton.Visible=loading;
        if(loading && currently.Controls.GetChildIndex(currentSkeleton)!=0) currentSkeleton.BringToFront();
    }
    bool UpdateIdle => !sessionLocked && !Visible && !bridge.ReconnectPending && !dialogOpen && !pendingAction && !exited && DateTime.UtcNow >= pairingUntil;
    async void CheckUpdate(bool manual = false)
    {
        if (updateBusy || DateTime.UtcNow < nextUpdate) return;
        if (!Updater.Enabled) {
            nextUpdate = DateTime.UtcNow.AddHours(1);
            if (manual) tray.ShowBalloonTip(4000,"ClockBook Quick Switch","Signed updates are not configured in this build.",ToolTipIcon.Info);
            return;
        }
        if (!UpdateIdle) {
            if (manual) tray.ShowBalloonTip(4000,"ClockBook Quick Switch","Close Quick Switch and disconnect its browser connection before checking.",ToolTipIcon.Info);
            return;
        }
        updateBusy = true; nextUpdate = DateTime.UtcNow.AddMinutes(30);
        try {
            using var package = await Task.Run(Updater.Fetch);
            if (exited || IsDisposed) return;
            if (package == null) {
                if (manual) tray.ShowBalloonTip(4000,"ClockBook Quick Switch","No newer verified update is available.",ToolTipIcon.Info);
                return;
            }
            if (!UpdateIdle) { nextUpdate = DateTime.UtcNow.AddMinutes(2); return; }
            package.Launch();
            exited = true; Close();
        } catch {
            if (manual && !IsDisposed) tray.ShowBalloonTip(4000,"ClockBook Quick Switch","Update was not installed. Try again later.",ToolTipIcon.Warning);
        } finally { updateBusy = false; }
    }
    void Tick()
    {
        if (sessionLocked) return;
        if (!Visible) { CheckUpdate(); return; }
        if (pending != null && DateTime.UtcNow > deadline) { bool uncertain = pendingAction, confirmed = awaitingRefresh; Clear(); bridge.Disconnect(); SetMessage(confirmed ? "Timer update confirmed. Current timer unavailable; check ClockBook." : uncertain ? "Timer update not confirmed. Check ClockBook before retrying." : "ClockBook is unavailable. Pair again from the tray."); return; }
        if (pending == null && bridge.Connected && (dirty || (DateTime.UtcNow-lastRead).TotalSeconds >= 4)) RequestRead(false);
        UpdateTracking(); UpdateButtons();
    }
    void UpdateTrackingLayout()
    {
        if (compactTrackingHeight == 0 || applyingLayout) return;
        int next = QuickSwitchLayout.TimerHeight(compactTrackingHeight,expandedTrackingHeight,running!=null || IsInitialLoading,awaitingRefresh,trackingExpanded);
        next += D(8);
        if (layout.RowStyles[1].Height == next) return;
        trackingExpanded = next-D(8) == expandedTrackingHeight;
        layout.RowStyles[1].Height = next;
    }
    void ClearRowTip()
    {
        if (hoverTip.Length == 0) return;
        hoverTip = "";
        rowTip.Hide(results);
        rowTip.SetToolTip(results, "");
    }
    void UpdateRowTip(Point point)
    {
        int index = results.IndexFromPoint(point);
        if (sessionLocked || !Visible || !bridge.Connected || index < 0 || results.Items[index] is not TaskRow row)
        { ClearRowTip(); return; }
        string tip = row.name + "\r\n" + row.client;
        if (hoverTip == tip) return;
        ClearRowTip();
        hoverTip = tip;
        rowTip.SetToolTip(results, tip);
    }
    void DrawRow(object? sender, DrawItemEventArgs e)
    {
        if(e.Index<0 || e.Index>=results.Items.Count || results.Items[e.Index] is not TaskRow row) return;
        bool selected=(e.State&DrawItemState.Selected)!=0;
        using(var background=new SolidBrush(Palette.Background)) e.Graphics.FillRectangle(background,e.Bounds);
        var card=new Rectangle(e.Bounds.X+D(1),e.Bounds.Y+D(2),Math.Max(1,e.Bounds.Width-D(2)),Math.Max(1,e.Bounds.Height-D(4)));
        if(selected) Palette.DrawSurface(e.Graphics,card,D(8),Palette.Selected,Palette.Accent);
        else { using var separator=new Pen(Palette.Divider); e.Graphics.DrawLine(separator,card.Left+D(8),card.Bottom-1,card.Right-D(8),card.Bottom-1); }
        int WidthOf(string value,Font font)=>TextRenderer.MeasureText(e.Graphics,value,font,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Width;
        int pad=D(12), icon=D(8), iconLeft=card.X+pad, textLeft=iconLeft+icon+D(9);
        using(var dot=new SolidBrush(row.blocked?Palette.Muted:row.status=="running"?Palette.Accent:row.status=="paused"?Color.FromArgb(122,164,143):Palette.Border))
            e.Graphics.FillEllipse(dot,iconLeft,card.Y+(card.Height-icon)/2,icon,icon);
        int rightWidth=Math.Max(D(86),WidthOf("Unavailable",rowDetailFont)+D(8));
        int inner=Math.Max(1,card.Right-pad-rightWidth-D(8)-textLeft);
        int line=TextRenderer.MeasureText(e.Graphics,"Ag",rowTitleFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        int detailHeight=TextRenderer.MeasureText(e.Graphics,"Ag",rowDetailFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        var (first,second)=QuickSwitchLayout.WrapTitle(row.name,value=>WidthOf(value,rowTitleFont)<=inner);
        int titleHeight=line*(second.Length==0?1:2);
        int top=card.Y+Math.Max(D(2),(card.Height-titleHeight-detailHeight-D(3))/2);
        var flags=RowTextFlags|TextFormatFlags.EndEllipsis;
        TextRenderer.DrawText(e.Graphics,first,rowTitleFont,new Rectangle(textLeft,top,inner,line),Palette.Text,flags);
        if(second.Length>0) TextRenderer.DrawText(e.Graphics,second,rowTitleFont,new Rectangle(textLeft,top+line,inner,line),Palette.Text,flags);
        string detail=row.client+(row.id==previousTaskId?" · Last active":"");
        TextRenderer.DrawText(e.Graphics,detail,rowDetailFont,new Rectangle(textLeft,top+titleHeight+D(3),inner,detailHeight),Palette.Muted,flags);
        string status=row.blocked?"Unavailable":row.status=="running"?"Running":row.status=="paused"?"Paused":"Not tracked";
        int rightX=card.Right-pad-rightWidth;
        bool showTime=row.status!="todo"||row.elapsed>0;
        int rightTop=card.Y+(card.Height-detailHeight*(showTime?2:1)-D(showTime?3:0))/2;
        TextRenderer.DrawText(e.Graphics,status,rowDetailFont,new Rectangle(rightX,rightTop,rightWidth,detailHeight),
            row.blocked?Palette.Muted:row.status=="running"?Palette.Accent:Palette.Muted,flags|TextFormatFlags.Right);
        if(showTime) TextRenderer.DrawText(e.Graphics,QuickSwitchLayout.ClockLabel(row.elapsed),rowDetailFont,
            new Rectangle(rightX,rightTop+detailHeight+D(3),rightWidth,detailHeight),Palette.Text,flags|TextFormatFlags.Right);
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exited && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; HideWindow(); return; }
        CloseResizeOutline(); Save(); timer.Stop(); SystemEvents.SessionSwitch -= SessionChanged; SystemEvents.PowerModeChanged -= PowerChanged;
        if (registered) UnregisterHotKey(Handle,HotkeyId); if (hideRegistered) UnregisterHotKey(Handle,HideHotkeyId); tray.Visible = false; tray.Dispose(); bridge.Dispose(); appIcon?.Dispose(); rowTip.Dispose(); controlsTip.Dispose(); rowTitleFont.Dispose(); rowDetailFont.Dispose(); base.OnFormClosing(e);
    }
}
