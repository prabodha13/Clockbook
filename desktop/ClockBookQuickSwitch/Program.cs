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

internal sealed record TaskRow(string id, string client, string name, string status, long elapsed, bool blocked, string reason)
{
    public string Action => blocked ? "Open ClockBook" : status == "running" ? "Pause" : status == "paused" ? "Resume" : "Start";
    public override string ToString() => $"{name} | {client} • {Action}";
}
internal sealed record Preferences(int X = -1, int Y = -1, uint Modifiers = 3, int Key = 32);

internal sealed class Companion : Form
{
    static readonly Color Cream = Color.FromArgb(249, 248, 243), Green = Color.FromArgb(26, 89, 65), Ink = Color.FromArgb(28, 45, 38);
    readonly Bridge bridge = new();
    readonly NotifyIcon tray;
    readonly TextBox search = new() { Dock = DockStyle.Top, PlaceholderText = "Search client or task", Font = new Font("Segoe UI", 12), MaxLength = 160 };
    readonly ListBox results = new() { Dock = DockStyle.Fill, DrawMode = DrawMode.OwnerDrawFixed, ItemHeight = 54, IntegralHeight = false, BorderStyle = BorderStyle.None };
    readonly Label tracking = new() { AutoEllipsis = true, Dock = DockStyle.Fill, Font = new Font("Segoe UI", 10), ForeColor = Green };
    readonly Button pause = new() { Text = "Pause", Width = 90, Dock = DockStyle.Right, Enabled = false };
    readonly Label message = new() { Dock = DockStyle.Bottom, Height = 44, ForeColor = Green, Padding = new Padding(8) };
    readonly Button action = new() { Text = "Start / Resume", Dock = DockStyle.Bottom, Height = 35, Enabled = false, BackColor = Green, ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
    readonly System.Windows.Forms.Timer timer = new() { Interval = 500 };
    readonly string prefPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ClockBookQuickSwitch", "preferences.json");
    Preferences prefs;
    TaskRow? running;
    DateTime snapshotAt, deadline, lastRead;
    string? pending, previousTaskId;
    bool pendingAction, dirty, registered, bridgeReady, exited, startup = true;
    IntPtr previousWindow;
    const int HotkeyId = 77;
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
        Text = "ClockBook Quick Switch"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false;
        TopMost = true; StartPosition = FormStartPosition.Manual; Size = new Size(540, 465);
        BackColor = Cream; ForeColor = Ink; Font = new Font("Segoe UI", 10); KeyPreview = true;
        Padding = new Padding(14);
        var title = new Panel { Dock = DockStyle.Top, Height = 37 };
        var caption = new Label { Text = "ClockBook  |  Quick Switch", Dock = DockStyle.Fill, Font = new Font("Segoe UI Semibold", 12), ForeColor = Green };
        var close = new Button { Text = "×", Dock = DockStyle.Right, Width = 38, FlatStyle = FlatStyle.Flat, AccessibleName = "Close Quick Switch" };
        close.Click += (_, _) => HideWindow(); title.Controls.Add(caption); title.Controls.Add(close);
        caption.MouseDown += (_, e) => { if (e.Button == MouseButtons.Left) { ReleaseCapture(); SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); } };
        var currently = new Panel { Dock = DockStyle.Top, Height = 76, BackColor = Color.FromArgb(228, 240, 233), Padding = new Padding(10) };
        currently.Controls.Add(tracking); currently.Controls.Add(pause);
        var help = new Label { Text = "↑ ↓ Navigate    Enter: selected action    Esc: close", Dock = DockStyle.Bottom, Height = 25, ForeColor = Green };
        Controls.Add(results); Controls.Add(action); Controls.Add(message); Controls.Add(help); Controls.Add(search); Controls.Add(currently); Controls.Add(title);
        search.AccessibleName = "Search client or task"; results.AccessibleName = "Eligible tasks";
        search.TabIndex=0; results.TabIndex=1; action.TabIndex=2; currently.TabIndex=3; pause.TabIndex=0; title.TabIndex=4; close.TabIndex=0;
        results.DrawItem += DrawRow; results.SelectedIndexChanged += (_, _) => UpdateButtons();
        results.DoubleClick += (_, _) => Act(results.SelectedItem as TaskRow);
        action.Click += (_, _) => Act(results.SelectedItem as TaskRow); pause.Click += (_, _) => Act(running);
        search.TextChanged += (_, _) => { dirty = true; UpdateButtons(); };
        var menu = new ContextMenuStrip();
        menu.Items.Add("Pair browser", null, (_, _) => Pair());
        menu.Items.Add("Quick Switch", null, (_, _) => ShowWindow());
        menu.Items.Add("Change shortcut", null, (_, _) => Configure());
        menu.Items.Add("Disconnect", null, (_, _) => bridge.Disconnect());
        menu.Items.Add("Exit", null, (_, _) => { exited = true; Close(); });
        tray = new NotifyIcon { Icon = SystemIcons.Application, Text = "ClockBook Quick Switch", ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += (_, _) => ShowWindow();
        bridge.Message += raw => Ui(() => Receive(raw));
        bridge.Disconnected += () => Ui(() => { bool uncertain = pendingAction; Clear(); if (Visible && !message.Text.StartsWith("Timer update not confirmed", StringComparison.Ordinal)) SetMessage(uncertain ? "Timer update not confirmed. Check ClockBook before retrying." : "Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray."); });
        SystemEvents.SessionSwitch += SessionChanged;
        SystemEvents.PowerModeChanged += PowerChanged;
        timer.Tick += (_, _) => Tick(); timer.Start();
        _ = Handle;
        registered = RegisterHotKey(Handle, HotkeyId, prefs.Modifiers | 0x4000, (uint)prefs.Key);
        if (!registered) tray.ShowBalloonTip(5000, "ClockBook Quick Switch", "Shortcut unavailable. Choose another shortcut from the tray.", ToolTipIcon.Warning);
        StartBridge();
    }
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
    void SessionChanged(object? s, SessionSwitchEventArgs e) { if (e.Reason == SessionSwitchReason.SessionLock || e.Reason == SessionSwitchReason.SessionLogoff) Ui(() => { bridge.Disconnect(); HideWindow(true); }); }
    void PowerChanged(object? s, PowerModeChangedEventArgs e) { if (e.Mode == PowerModes.Suspend) Ui(() => { bridge.Disconnect(); HideWindow(true); }); }
    protected override void WndProc(ref Message m) { if (m.Msg == 0x0312 && m.WParam.ToInt32() == HotkeyId) { if (Visible) HideWindow(); else ShowWindow(); } base.WndProc(ref m); }
    protected override bool ProcessCmdKey(ref Message msg, Keys key)
    {
        if (key == Keys.Escape) { HideWindow(); return true; }
        if ((search.Focused || results.Focused) && (key == Keys.Up || key == Keys.Down))
        {
            if (results.Items.Count > 0) results.SelectedIndex = Math.Clamp(results.SelectedIndex + (key == Keys.Up ? -1 : 1), 0, results.Items.Count - 1);
            return true;
        }
        if ((search.Focused || results.Focused) && key == Keys.Enter) { Act(results.SelectedItem as TaskRow); return true; }
        return base.ProcessCmdKey(ref msg, key);
    }
    void ShowWindow()
    {
        if (Visible) { Activate(); return; }
        previousWindow = GetForegroundWindow();
        Clear(); search.Text = "";
        var screen = Screen.FromHandle(previousWindow);
        var point = new Point(prefs.X,prefs.Y);
        if (!Screen.AllScreens.Any(s => s.WorkingArea.Contains(new Rectangle(point, Size))))
            point = new Point(screen.WorkingArea.Left + (screen.WorkingArea.Width - Width) / 2, screen.WorkingArea.Top + (screen.WorkingArea.Height - Height) / 3);
        Location = point; Show(); Activate(); search.Focus();
        if (!bridge.Connected) SetMessage("Open ClockBook and sign in to use Quick Switch. Pair the browser from the tray.");
        else { SetMessage("Loading your tasks…"); RequestRead(true); }
    }
    void HideWindow(bool force = false)
    {
        if (pendingAction && !force) { SetMessage("Waiting for ClockBook to confirm the timer update…"); return; }
        if (!Visible) return;
        Save(); Hide(); search.Text = ""; Clear(); _ = bridge.Send(new {v=1,type="clear",id=Guid.NewGuid().ToString("N")});
        if (!force && previousWindow != IntPtr.Zero && IsWindow(previousWindow)) SetForegroundWindow(previousWindow);
    }
    void Pair()
    {
        if (!bridgeReady) { MessageBox.Show("The local companion connection is unavailable."); return; }
        HideWindow(true);
        string code = bridge.NewCode();
        using var dialog = new Form { Text = "Pair ClockBook browser", Size = new Size(500, 190), StartPosition = FormStartPosition.CenterScreen, TopMost = true, FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false };
        var text = new Label { Text = "In ClockBook, open Quick Switch and paste this one-time code. It expires in two minutes.", Dock = DockStyle.Top, Height = 52, Padding = new Padding(8) };
        var input = new TextBox { Text = code, ReadOnly = true, Dock = DockStyle.Top };
        var copy = new Button { Text = "Copy code", Dock = DockStyle.Bottom, Height = 34 };
        copy.Click += (_, _) => { try { Clipboard.SetText(code); copy.Text = "Copied"; } catch {input.SelectAll();} };
        dialog.Controls.Add(input); dialog.Controls.Add(text); dialog.Controls.Add(copy); dialog.ShowDialog();
    }
    void Configure()
    {
        using var dialog = new Form { Text = "Quick Switch shortcut", Size = new Size(335, 205), FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen, TopMost = true, MaximizeBox = false };
        var modifiers = new ComboBox { Dock = DockStyle.Top, DropDownStyle = ComboBoxStyle.DropDownList };
        modifiers.Items.AddRange(new object[]{"Ctrl + Alt", "Ctrl + Shift", "Alt + Shift", "Ctrl + Alt + Shift"});
        uint[] masks = {3,6,5,7}; modifiers.SelectedIndex = Math.Max(0,Array.IndexOf(masks,prefs.Modifiers));
        var keys = new ComboBox { Dock = DockStyle.Top, DropDownStyle = ComboBoxStyle.DropDownList };
        keys.Items.AddRange(new object[]{"Space","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12","Q","W","E","R","T","S","D","F","G","H","J","K","L"});
        keys.SelectedItem = ((Keys)prefs.Key).ToString(); if(keys.SelectedIndex < 0) keys.SelectedIndex = 0;
        var save = new Button { Text = "Save shortcut", Dock = DockStyle.Bottom, Height = 36 };
        save.Click += (_, _) => {
            uint mask = masks[modifiers.SelectedIndex]; int key = (int)Enum.Parse<Keys>(keys.Text);
            if (registered) UnregisterHotKey(Handle, HotkeyId);
            if (!RegisterHotKey(Handle, HotkeyId, mask | 0x4000, (uint)key)) {
                registered = RegisterHotKey(Handle, HotkeyId, prefs.Modifiers | 0x4000, (uint)prefs.Key);
                MessageBox.Show(dialog, "This shortcut is already in use. Choose another."); return;
            }
            registered = true; prefs = prefs with {Modifiers=mask,Key=key}; Save(); dialog.Close();
        };
        dialog.Controls.Add(keys); dialog.Controls.Add(modifiers); dialog.Controls.Add(save); dialog.ShowDialog();
    }
    Preferences LoadPreferences() { try { return JsonSerializer.Deserialize<Preferences>(File.ReadAllText(prefPath)) ?? new(); } catch { return new(); } }
    void Save() { try { if (Visible) prefs = prefs with {X=Left,Y=Top}; Directory.CreateDirectory(Path.GetDirectoryName(prefPath)!); File.WriteAllText(prefPath,JsonSerializer.Serialize(prefs)); } catch {} }
    void SetMessage(string value) { message.Text = value; }
    void Clear() { pending = null; pendingAction = false; running = null; previousTaskId = null; results.Items.Clear(); tracking.Text = "No timer available"; dirty = false; UpdateButtons(); }
    void UpdateButtons() { bool available = !pendingAction && pending == null && !dirty && bridge.Connected && (DateTime.UtcNow-snapshotAt).TotalSeconds < 9; pause.Enabled = available && running != null; action.Enabled = available && results.SelectedItem is TaskRow row && !row.blocked; action.Text = results.SelectedItem is TaskRow t ? (t.blocked ? t.reason : t.Action) : "Select a task"; }
    async void RequestRead(bool refresh)
    {
        if (!Visible || pending != null || !bridge.Connected) return;
        dirty = false; pending = Guid.NewGuid().ToString("N"); pendingAction = false; deadline = DateTime.UtcNow.AddSeconds(9); lastRead = DateTime.UtcNow;
        UpdateButtons();
        if (!await bridge.Send(new {v=1,type="read",id=pending,query=search.Text,refresh})) { Clear(); SetMessage("ClockBook is unavailable."); }
    }
    async void Act(TaskRow? row)
    {
        if (row == null || row.blocked || pending != null || dirty || !bridge.Connected || (DateTime.UtcNow-snapshotAt).TotalSeconds >= 9) return;
        pending = Guid.NewGuid().ToString("N"); pendingAction = true; deadline = DateTime.UtcNow.AddSeconds(22); UpdateButtons(); SetMessage("Confirming timer update…");
        if (!await bridge.Send(new {v=1,type="act",id=pending,task=row.id})) { Clear(); SetMessage("Timer update not confirmed. Check ClockBook."); }
    }
    void Receive(string raw)
    {
        if (!Visible || pending == null) return;
        try
        {
            using var parsed = JsonDocument.Parse(raw); var m = parsed.RootElement;
            if (m.GetProperty("v").GetInt32() != 1 || m.GetProperty("id").GetString() != pending) return;
            string? type = m.GetProperty("type").GetString(); bool wasAction = pendingAction; pending = null; pendingAction = false;
            if (type == "success" && wasAction) { HideWindow(); return; }
            if (type == "error") {
                Clear(); SetMessage(m.GetProperty("message").GetString()?[..Math.Min(200,m.GetProperty("message").GetString()!.Length)] ?? "ClockBook is unavailable.");
                lastRead = DateTime.UtcNow; return;
            }
            if (type != "snapshot" || wasAction) { bridge.Disconnect(); return; }
            var newRows = m.GetProperty("rows").Deserialize<TaskRow[]>() ?? [];
            if (newRows.Length > 30 || newRows.Any(t => t.status is not ("todo" or "paused" or "running"))) { bridge.Disconnect(); return; }
            previousTaskId = m.GetProperty("previous").GetString();
            string? selected = (results.SelectedItem as TaskRow)?.id ?? previousTaskId;
            running = m.GetProperty("running").Deserialize<TaskRow>();
            snapshotAt = DateTime.UtcNow;
            results.BeginUpdate(); results.Items.Clear(); foreach (var row in newRows) results.Items.Add(row); results.EndUpdate();
            if (results.Items.Count > 0) { var index = Array.FindIndex(newRows, x => x.id == selected); results.SelectedIndex = index >= 0 ? index : Math.Max(0,Array.FindIndex(newRows, x=>!x.blocked)); }
            SetMessage(newRows.Length == 0 ? "No matching eligible tasks." : string.IsNullOrWhiteSpace(search.Text) ? "Recent tasks and work planned for today" : "Search results");
            UpdateTracking(); UpdateButtons();
        }
        catch { bridge.Disconnect(); }
    }
    void UpdateTracking() {
        if (running == null) { tracking.Text = "No timer running"; return; }
        long seconds = running.elapsed + Math.Max(0,(long)(DateTime.UtcNow-snapshotAt).TotalSeconds);
        tracking.Text = $"NOW TRACKING   {seconds/3600:00}:{seconds/60%60:00}:{seconds%60:00}\r\n{running.name}\r\n{running.client}";
    }
    void Tick()
    {
        if (!Visible) return;
        if (pending != null && DateTime.UtcNow > deadline) { bool uncertain = pendingAction; Clear(); bridge.Disconnect(); SetMessage(uncertain ? "Timer update not confirmed. Check ClockBook before retrying." : "ClockBook is unavailable. Pair again from the tray."); return; }
        if (pending == null && bridge.Connected && (dirty || (DateTime.UtcNow-lastRead).TotalSeconds >= 4)) RequestRead(false);
        UpdateTracking(); UpdateButtons();
    }
    void DrawRow(object? sender, DrawItemEventArgs e)
    {
        if (e.Index < 0 || e.Index >= results.Items.Count || results.Items[e.Index] is not TaskRow row) return;
        bool selected = (e.State & DrawItemState.Selected) != 0;
        using var bg = new SolidBrush(selected ? Color.FromArgb(222,236,226) : Cream);
        e.Graphics.FillRectangle(bg,e.Bounds);
        TextRenderer.DrawText(e.Graphics,row.name,e.Font ?? Font,new Rectangle(e.Bounds.X+8,e.Bounds.Y+5,e.Bounds.Width-125,22),Ink,TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine);
        string detail = (row.id == previousTaskId ? "Previously active · " : "") + row.client + (row.status == "paused" ? $" · {row.elapsed/60}m" : "");
        TextRenderer.DrawText(e.Graphics,detail,e.Font ?? Font,new Rectangle(e.Bounds.X+8,e.Bounds.Y+27,e.Bounds.Width-125,20),Green,TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine);
        TextRenderer.DrawText(e.Graphics,row.Action,e.Font ?? Font,new Rectangle(e.Bounds.Right-112,e.Bounds.Y+10,105,35),Green,TextFormatFlags.Right|TextFormatFlags.VerticalCenter|TextFormatFlags.WordBreak);
        e.DrawFocusRectangle();
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exited && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; HideWindow(); return; }
        Save(); timer.Stop(); SystemEvents.SessionSwitch -= SessionChanged; SystemEvents.PowerModeChanged -= PowerChanged;
        if (registered) UnregisterHotKey(Handle,HotkeyId); tray.Visible = false; tray.Dispose(); bridge.Dispose(); base.OnFormClosing(e);
    }
}
