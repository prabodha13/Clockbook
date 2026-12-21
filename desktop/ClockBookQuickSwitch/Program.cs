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

internal sealed record Preferences(int X = -1, int Y = -1, uint Modifiers = 3, int Key = 32, int Width = 520, int Height = 590);

internal sealed class Companion : Form
{
    static readonly Color Cream = Color.FromArgb(245, 246, 241), Green = Color.FromArgb(36, 92, 67), Ink = Color.FromArgb(28, 35, 32), Muted = Color.FromArgb(91, 102, 95), Line = Color.FromArgb(219, 223, 213), Soft = Color.FromArgb(228, 238, 231);
    readonly Bridge bridge = new();
    readonly NotifyIcon tray;
    readonly Icon? appIcon;
    readonly TableLayoutPanel layout = new() { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 8, Margin = System.Windows.Forms.Padding.Empty };
    readonly Panel title = new() { Dock = DockStyle.Fill, Margin = System.Windows.Forms.Padding.Empty };
    readonly Label caption = new() { Text = "ClockBook  /  Quick Switch", Dock = DockStyle.Fill, Font = new Font("Segoe UI Semibold", 12), ForeColor = Color.White, TextAlign = ContentAlignment.MiddleLeft };
    readonly Panel currently = new() { Dock = DockStyle.Fill, BackColor = Soft, Margin = System.Windows.Forms.Padding.Empty };
    readonly Label tracking = new() { AutoEllipsis = true, Dock = DockStyle.Fill, Font = new Font("Segoe UI", 10), ForeColor = Green, TextAlign = ContentAlignment.MiddleLeft };
    readonly Button pause = new() { Text = "Pause", Dock = DockStyle.Right, Enabled = false };
    readonly Panel searchPanel = new() { Dock = DockStyle.Fill, Margin = System.Windows.Forms.Padding.Empty };
    readonly Label searchLabel = new() { Text = "Search client or task", Dock = DockStyle.Top, ForeColor = Muted, Font = new Font("Segoe UI", 9) };
    readonly TextBox search = new() { Dock = DockStyle.Top, PlaceholderText = "Search tasks…", Font = new Font("Segoe UI", 11), MaxLength = 160, BorderStyle = BorderStyle.FixedSingle };
    readonly Label section = new() { Text = "Your tasks", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, ForeColor = Muted, Font = new Font("Segoe UI Semibold", 9), Margin = System.Windows.Forms.Padding.Empty };
    readonly ListBox results = new() { Dock = DockStyle.Fill, DrawMode = DrawMode.OwnerDrawFixed, IntegralHeight = false, BorderStyle = BorderStyle.FixedSingle, BackColor = Color.White, ForeColor = Ink, Font = new Font("Segoe UI", 10), Margin = System.Windows.Forms.Padding.Empty };
    readonly Label message = new() { Dock = DockStyle.Fill, ForeColor = Muted, Font = new Font("Segoe UI", 9), TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true, Margin = System.Windows.Forms.Padding.Empty };
    readonly Button action = new() { Text = "Select a task", Dock = DockStyle.Fill, Enabled = false };
    readonly Label help = new() { Text = "↑ ↓  Navigate     Enter  Confirm     Esc  Hide", Dock = DockStyle.Fill, ForeColor = Muted, Font = new Font("Segoe UI", 9), TextAlign = ContentAlignment.MiddleLeft, Margin = System.Windows.Forms.Padding.Empty };
    readonly Font rowTitleFont = new("Segoe UI Semibold", 10);
    readonly Font rowDetailFont = new("Segoe UI", 9);
    readonly ToolTip rowTip = new() { InitialDelay = 500, ReshowDelay = 200, AutoPopDelay = 10000 };
    static readonly Color SelectedRow = Color.FromArgb(214, 233, 220);
    const TextFormatFlags RowTextFlags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine;
    int compactTrackingHeight, expandedTrackingHeight;
    bool trackingExpanded;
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
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    public Companion()
    {
        prefs = LoadPreferences();
        AutoScaleMode = AutoScaleMode.None; // All pixel dimensions below share one DPI scale.
        Text = "ClockBook Quick Switch"; FormBorderStyle = FormBorderStyle.SizableToolWindow; ShowInTaskbar = false; MaximizeBox = false; MinimizeBox = false;
        TopMost = true; StartPosition = FormStartPosition.Manual; ClientSize = new Size(520, 555);
        BackColor = Cream; ForeColor = Ink; Font = new Font("Segoe UI", 10); KeyPreview = true;
        appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (appIcon != null) Icon = appIcon;
        StyleButton(pause, false); StyleButton(action, true);
        title.BackColor = Green; title.Controls.Add(caption);
        caption.MouseDown += (_, e) => { if (e.Button == MouseButtons.Left) { ReleaseCapture(); SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); } };
        currently.Controls.Add(tracking); currently.Controls.Add(pause);
        searchPanel.Controls.Add(search); searchPanel.Controls.Add(searchLabel);
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        for (int i=0; i<8; i++) layout.RowStyles.Add(new RowStyle(i == 4 ? SizeType.Percent : SizeType.Absolute, i == 4 ? 100 : 1));
        Control[] children = {title, currently, searchPanel, section, results, message, action, help};
        for (int i=0; i<children.Length; i++) layout.Controls.Add(children[i],0,i);
        Controls.Add(layout);
        search.AccessibleName = "Search client or task"; results.AccessibleName = "Eligible tasks";
        search.TabIndex=0; results.TabIndex=1; action.TabIndex=2; currently.TabIndex=3; pause.TabIndex=0; title.TabIndex=4;
        results.DrawItem += DrawRow; results.SelectedIndexChanged += (_, _) => { if (!updatingRows) UpdateButtons(); };
        results.MouseMove += (_, e) => UpdateRowTip(e.Location);
        results.MouseLeave += (_, _) => ClearRowTip();
        results.MouseWheel += (_, _) => ClearRowTip();
        results.DoubleClick += (_, _) => Act(results.SelectedItem as TaskRow);
        action.Click += (_, _) => Act(results.SelectedItem as TaskRow); pause.Click += (_, _) => Act(running,true);
        search.TextChanged += (_, _) => { dirty = true; awaitingQuery = true; queued = null; UpdateButtons(); };
        var menu = new ContextMenuStrip();
        menu.Items.Add("Pair browser", null, (_, _) => Pair());
        menu.Items.Add("Quick Switch", null, (_, _) => ShowWindow());
        var hideItem = menu.Items.Add("Hide Quick Switch", null, (_, _) => HideWindow());
        menu.Items.Add("Change shortcut", null, (_, _) => Configure());
        menu.Items.Add("Disconnect", null, (_, _) => bridge.Disconnect());
        menu.Items.Add("Forget remembered browser", null, (_, _) => {
            try { bridge.ForgetDevice(); tray.ShowBalloonTip(4000,"ClockBook Quick Switch","Remembered browser removed.",ToolTipIcon.Info); }
            catch { tray.ShowBalloonTip(5000,"ClockBook Quick Switch","Could not remove device trust. Contact IT.",ToolTipIcon.Warning); }
        });
        menu.Items.Add("Check for updates", null, (_, _) => { nextUpdate = DateTime.UtcNow; CheckUpdate(true); });
        menu.Items.Add("Exit", null, (_, _) => { exited = true; Close(); });
        tray = new NotifyIcon { Icon = appIcon ?? SystemIcons.Application, Text = "ClockBook Quick Switch", ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += (_, _) => ShowWindow();
        bridge.Message += raw => Ui(() => Receive(raw));
        bridge.Disconnected += () => Ui(() => { bool uncertain = pendingAction, confirmed = awaitingRefresh; Clear(); if (Visible && !message.Text.StartsWith("Timer update", StringComparison.Ordinal)) SetMessage(confirmed ? "Timer update confirmed. Current timer unavailable; check ClockBook." : uncertain ? "Timer update not confirmed. Check ClockBook before retrying." : "Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray."); });
        SystemEvents.SessionSwitch += SessionChanged;
        SystemEvents.PowerModeChanged += PowerChanged;
        timer.Tick += (_, _) => Tick(); timer.Start();
        _ = Handle;
        ApplyDpiLayout(DeviceDpi, Screen.FromHandle(Handle).WorkingArea);
        DpiChanged += (_, e) => { if (!IsDisposed) BeginInvoke(() => ApplyDpiLayout(e.DeviceDpiNew, Screen.FromHandle(Handle).WorkingArea)); };
        registered = RegisterHotKey(Handle, HotkeyId, prefs.Modifiers | 0x4000, (uint)prefs.Key);
        if (!registered) tray.ShowBalloonTip(5000, "ClockBook Quick Switch", "Shortcut unavailable. Choose another shortcut from the tray.", ToolTipIcon.Warning);
        hideRegistered = RegisterHotKey(Handle, HideHotkeyId, 3 | 0x4000, (uint)Keys.X);
        if (hideRegistered) {
            hideItem.Text = "Hide Quick Switch (Ctrl + Alt + X)";
            help.Text = "↑ ↓  Navigate     Enter  Confirm     Ctrl+Alt+X  Hide";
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
    void ApplyDpiLayout(int dpi, Rectangle work)
    {
        uiDpi = Math.Max(96,dpi);
        applyingLayout = true; SuspendLayout(); layout.SuspendLayout();
        // Owner-drawn rows and native controls must scale together, including 150/200% displays.
        using var g = CreateGraphics();
        int line = TextRenderer.MeasureText(g,"Ag",Font).Height;
        int detail = TextRenderer.MeasureText(g,"Ag",rowDetailFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        int titleLine = TextRenderer.MeasureText(g,"Ag",rowTitleFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        int trackingLine = TextRenderer.MeasureText(g,"Ag",tracking.Font).Height;
        int header = TextRenderer.MeasureText(g,"Ag",caption.Font).Height;
        Padding = new Padding(D(12));
        compactTrackingHeight = Math.Max(D(34),trackingLine+D(12));
        expandedTrackingHeight = Math.Max(D(76),trackingLine*4+D(12));
        int timerHeight = QuickSwitchLayout.TimerHeight(compactTrackingHeight,expandedTrackingHeight,running!=null,awaitingRefresh,trackingExpanded);
        trackingExpanded = timerHeight == expandedTrackingHeight;
        int searchLabelHeight = Math.Max(D(17),detail);
        int[] heights = { Math.Max(D(34),header+D(8)), timerHeight,
            Math.Max(D(46),searchLabelHeight+search.PreferredHeight+D(9)), Math.Max(D(24),detail+D(6)),
            0,Math.Max(D(34),detail*2+D(4)),Math.Max(D(36),line+D(10)),Math.Max(D(25),detail+D(6)) };
        for (int i=0;i<heights.Length;i++) if(i!=4) layout.RowStyles[i].Height=heights[i];
        caption.Padding = new Padding(D(10),0,D(8),0);
        currently.Padding = new Padding(D(8),D(5),D(8),D(5));
        pause.Width = Math.Max(D(78),TextRenderer.MeasureText(g,"Pause",pause.Font).Width+D(16));
        searchPanel.Padding = new Padding(0,D(6),0,0);
        searchLabel.Height = searchLabelHeight;
        search.Height = search.PreferredHeight; action.Margin = new Padding(0,D(2),0,D(2));
        results.ItemHeight = QuickSwitchLayout.RowHeight(titleLine*2,detail,D(2),D(8),D(51));
        // Reserve enough minimum space even when a timer starts. Changing timer
        // state only changes this row, never the user's chosen window bounds.
        int fixedHeight = heights.Sum()+Padding.Vertical+expandedTrackingHeight-timerHeight;
        int chromeW = Width - ClientSize.Width, chromeH = Height - ClientSize.Height;
        int availableW = Math.Max(1,work.Width-D(12)-chromeW), availableH = Math.Max(1,work.Height-D(12)-chromeH);
        int minW = Math.Min(availableW,Math.Max(D(420),TextRenderer.MeasureText(g,caption.Text,caption.Font).Width+Padding.Horizontal+D(22)));
        int minH = Math.Min(availableH,fixedHeight+results.ItemHeight);
        MinimumSize = Size.Empty;
        ClientSize = new Size(Math.Clamp(D(Math.Clamp(prefs.Width,420,3000)),minW,availableW),
            Math.Clamp(D(Math.Clamp(prefs.Height,400,3000)),minH,availableH));
        MinimumSize = new Size(minW+chromeW,minH+chromeH);
        layout.ResumeLayout(true); ResumeLayout(true);
        if (Visible) Location = ClampLocation(Location,work);
        applyingLayout = false;
        results.Invalidate();
    }
    protected override void OnResizeEnd(EventArgs e)
    {
        base.OnResizeEnd(e);
        if (Visible && !applyingLayout) Save();
    }
    Point ClampLocation(Point point, Rectangle work) => new(Math.Clamp(point.X,work.Left,Math.Max(work.Left,work.Right-Width)),Math.Clamp(point.Y,work.Top,Math.Max(work.Top,work.Bottom-Height)));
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
        if ((search.Focused || results.Focused) && (key == Keys.Up || key == Keys.Down))
        {
            ClearRowTip();
            if (results.Items.Count > 0) results.SelectedIndex = Math.Clamp(results.SelectedIndex + (key == Keys.Up ? -1 : 1), 0, results.Items.Count - 1);
            return true;
        }
        if ((search.Focused || results.Focused) && key == Keys.Enter) { Act(results.SelectedItem as TaskRow); return true; }
        return base.ProcessCmdKey(ref msg, key);
    }
    void ShowWindow()
    {
        if (sessionLocked) return;
        if (Visible) { Activate(); return; }
        previousWindow = GetForegroundWindow();
        Clear(); search.Text = "";
        var screen = Screen.FromHandle(previousWindow);
        var point = new Point(prefs.X,prefs.Y);
        var savedScreen = prefs.X == -1 && prefs.Y == -1 ? null : Screen.AllScreens.FirstOrDefault(s => s.WorkingArea.Contains(point));
        if (savedScreen == null)
            point = new Point(screen.WorkingArea.Left + (screen.WorkingArea.Width - Width) / 2, screen.WorkingArea.Top + (screen.WorkingArea.Height - Height) / 3);
        Location = point; Show(); ApplyDpiLayout(DeviceDpi,(savedScreen ?? Screen.FromHandle(Handle)).WorkingArea); Activate(); search.Focus();
        if (!bridge.Connected) SetMessage("Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray.");
        else { SetMessage("Loading your tasks…"); RequestRead(true); }
    }
    void HideWindow(bool force = false)
    {
        if (pendingAction && !force) { SetMessage("Waiting for ClockBook to confirm the timer update…"); return; }
        if (!Visible) return;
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
            if (Visible && !applyingLayout) prefs = prefs with {X=Left,Y=Top,Width=(int)Math.Round(ClientSize.Width*96.0/uiDpi),Height=(int)Math.Round(ClientSize.Height*96.0/uiDpi)};
            Directory.CreateDirectory(Path.GetDirectoryName(prefPath)!);
            File.WriteAllText(tmp,JsonSerializer.Serialize(prefs));
            File.Move(tmp,prefPath,true);
        }
        catch { try { File.Delete(tmp); } catch {} }
    }
    void SetMessage(string value) { serviceMessage = value; message.Text = value; }
    void UpdateSelectionMessage()
    {
        bool normal = serviceMessage == "Search results" || serviceMessage == "Recent tasks and work planned for today";
        string next = normal && results.SelectedItem is TaskRow {blocked:true} row ? row.reason :
            normal && DateTime.UtcNow < confirmedUntil ? "Timer updated. Current timer shown above." : serviceMessage;
        if (message.Text != next) message.Text = next;
    }
    void Clear()
    {
        pending = null; pendingAction = false; queued = null; awaitingRefresh = false; awaitingQuery = false;
        snapshotAt = default; confirmedUntil = default;
        ClearRowTip();
        running = null; previousTaskId = null; results.Items.Clear(); tracking.Text = "No timer available"; dirty = false; UpdateButtons();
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
        if (pause.Enabled != canPause) pause.Enabled = canPause;
        if (action.Enabled != canAct) action.Enabled = canAct;
        if (pause.Visible != (running != null)) pause.Visible = running != null;
        UpdateTrackingLayout();
        Color pauseColor = canPause ? Color.White : Soft, actionColor = canAct ? Green : Line, textColor = canAct ? Color.White : Muted;
        if (pause.BackColor != pauseColor) pause.BackColor = pauseColor;
        if (action.BackColor != actionColor) action.BackColor = actionColor;
        if (action.ForeColor != textColor) action.ForeColor = textColor;
        string label = results.SelectedItem is TaskRow t ? (t.blocked ? "Action unavailable" : t.Action) : "Select a task";
        if (action.Text != label) action.Text = label;
        UpdateSelectionMessage();
    }
    async void RequestRead(bool refresh)
    {
        if (sessionLocked || !Visible || pending != null || !bridge.Connected) return;
        dirty = false; string id = Guid.NewGuid().ToString("N"); pending = id; pendingAction = false;
        deadline = DateTime.UtcNow.AddSeconds(9); lastRead = DateTime.UtcNow;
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
            snapshotAt = DateTime.UtcNow;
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
        string next;
        if (awaitingRefresh) next = "Refreshing current timer…";
        else if (!bridge.Connected) next = "No timer available";
        else if (running == null) next = "No timer running";
        else {
            long seconds = running.elapsed + Math.Max(0,(long)(DateTime.UtcNow-snapshotAt).TotalSeconds);
            next = $"NOW TRACKING   {seconds/3600:00}:{seconds/60%60:00}:{seconds%60:00}\r\n{running.name}\r\n{running.client}";
        }
        if (tracking.Text != next) tracking.Text = next;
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
        int next = QuickSwitchLayout.TimerHeight(compactTrackingHeight,expandedTrackingHeight,running!=null,awaitingRefresh,trackingExpanded);
        if (layout.RowStyles[1].Height == next) return;
        trackingExpanded = next == expandedTrackingHeight;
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
        if (e.Index < 0 || e.Index >= results.Items.Count || results.Items[e.Index] is not TaskRow row) return;
        bool selected = (e.State & DrawItemState.Selected) != 0;
        using var bg = new SolidBrush(selected ? SelectedRow : Color.White);
        e.Graphics.FillRectangle(bg,e.Bounds);
        using var separator = new Pen(selected ? Color.FromArgb(177,205,186) : Line);
        e.Graphics.DrawLine(separator,e.Bounds.Left,e.Bounds.Bottom-1,e.Bounds.Right-1,e.Bounds.Bottom-1);
        if (selected) { using var accent = new SolidBrush(Green); e.Graphics.FillRectangle(accent,e.Bounds.Left,e.Bounds.Top,D(4),e.Bounds.Height-1); }
        int WidthOf(string value, Font font) => TextRenderer.MeasureText(e.Graphics,value,font,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Width;
        int pad=D(10), actionWidth=Math.Max(D(82),WidthOf("Unavailable",rowDetailFont)+D(4));
        int inner=Math.Max(1,e.Bounds.Width-pad*2-actionWidth-D(6));
        int line=TextRenderer.MeasureText(e.Graphics,"Ag",rowTitleFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        int detailHeight=TextRenderer.MeasureText(e.Graphics,"Ag",rowDetailFont,new Size(int.MaxValue,int.MaxValue),RowTextFlags).Height;
        var (first,second)=QuickSwitchLayout.WrapTitle(row.name,value=>WidthOf(value,rowTitleFont)<=inner);
        int titleHeight = line * (second.Length == 0 ? 1 : 2);
        int top=e.Bounds.Y+Math.Max(D(2),(e.Bounds.Height-titleHeight-detailHeight-D(2))/2);
        var flags = RowTextFlags | TextFormatFlags.EndEllipsis;
        TextRenderer.DrawText(e.Graphics,first,rowTitleFont,new Rectangle(e.Bounds.X+pad,top,inner,line),Ink,flags);
        if (second.Length > 0)
            TextRenderer.DrawText(e.Graphics,second,rowTitleFont,new Rectangle(e.Bounds.X+pad,top+line,inner,line),Ink,flags);
        string detail = row.client + (row.status != "todo" || row.elapsed > 0 ? $" · {QuickSwitchLayout.TimeLabel(row.elapsed)}" : "") +
            (row.id == previousTaskId ? " · Last active" : "");
        TextRenderer.DrawText(e.Graphics,detail,rowDetailFont,new Rectangle(e.Bounds.X+pad,top+titleHeight+D(2),inner,detailHeight),Muted,flags);
        string right = row.blocked ? "Unavailable" : row.Action;
        TextRenderer.DrawText(e.Graphics,right,rowDetailFont,new Rectangle(e.Bounds.Right-pad-actionWidth,e.Bounds.Top,actionWidth,e.Bounds.Height),row.blocked?Muted:Green,flags|TextFormatFlags.Right|TextFormatFlags.VerticalCenter);
        if ((e.State & DrawItemState.Focus)!=0) e.DrawFocusRectangle();
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exited && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; HideWindow(); return; }
        Save(); timer.Stop(); SystemEvents.SessionSwitch -= SessionChanged; SystemEvents.PowerModeChanged -= PowerChanged;
        if (registered) UnregisterHotKey(Handle,HotkeyId); if (hideRegistered) UnregisterHotKey(Handle,HideHotkeyId); tray.Visible = false; tray.Dispose(); bridge.Dispose(); appIcon?.Dispose(); rowTip.Dispose(); rowTitleFont.Dispose(); rowDetailFont.Dispose(); base.OnFormClosing(e);
    }
}
