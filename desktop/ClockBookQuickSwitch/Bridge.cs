using System.Net;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace ClockBookQuickSwitch;

internal sealed class Bridge : IDisposable
{
    const string Origin = "https://clockbook.up.railway.app";
    readonly object gate = new();
    readonly SemaphoreSlim sendGate = new(1);
    WebApplication? app;
    WebSocket? active;
    bool authenticated;
    byte[]? code;
    DateTime expires;
    byte[]? resumeHash;
    DateTime resumeUntil;
    readonly TimeSpan resumeGrace;
    internal Bridge(TimeSpan? resumeGrace = null) { this.resumeGrace = resumeGrace ?? TimeSpan.FromSeconds(90); }
    int connecting;
    bool locked;
    public event Action<string>? Message;
    public event Action? Disconnected;
    public bool Connected { get { lock (gate) return authenticated && active?.State == WebSocketState.Open; } }
    public bool ReconnectPending { get { lock (gate) return !locked && (active != null || ResumeValid()); } }
    bool ResumeValid()
    {
        if (resumeHash == null) return false;
        if (resumeUntil >= DateTime.UtcNow) return true;
        ClearResume(); return false;
    }
    void ClearResume()
    {
        if (resumeHash != null) CryptographicOperations.ZeroMemory(resumeHash);
        resumeHash = null; resumeUntil = default;
    }
    static byte[]? DecodeKey(string? value)
    {
        if (value?.Length != 64) return null;
        try { return Convert.FromHexString(value); } catch (FormatException) { return null; }
    }

    public async Task Start()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders(); // never log requests, codes or employee task data
        builder.WebHost.ConfigureKestrel(o =>
        {
            o.AddServerHeader = false;
            o.Listen(IPAddress.Loopback, 47391);
            o.Limits.MaxConcurrentConnections = 8;
            o.Limits.MaxConcurrentUpgradedConnections = 2;
            o.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(5);
            o.Limits.MaxRequestHeadersTotalSize = 8192;
        });
        app = builder.Build();
        app.UseWebSockets(new WebSocketOptions { AllowedOrigins = { Origin }, KeepAliveInterval = TimeSpan.FromSeconds(15) });
        app.Run(Handle);
        await app.StartAsync();
    }
    public string NewCode()
    {
        Disconnect();
        lock (gate) {
            if (locked) throw new InvalidOperationException("Windows session is locked.");
            code = RandomNumberGenerator.GetBytes(32); expires = DateTime.UtcNow.AddMinutes(2); return Convert.ToHexString(code);
        }
    }
    // Keep only the already authenticated transport across a normal lock.
    // An unused or in-progress pairing code cannot survive the lock.
    public void SetLocked(bool value)
    {
        lock (gate) { locked = value; if (value) { ClearCode(); if (active == null) ClearResume(); } }
    }
    void ClearCode() { if (code != null) CryptographicOperations.ZeroMemory(code); code = null; }
    public void Disconnect()
    {
        lock (gate) { ClearCode(); ClearResume(); active?.Abort(); active = null; authenticated = false; }
        Disconnected?.Invoke();
    }
    async Task Handle(HttpContext ctx)
    {
        if (ctx.Request.Path != "/quick-switch" || ctx.Request.QueryString.HasValue || !ctx.WebSockets.IsWebSocketRequest || ctx.Request.Host.Value != "127.0.0.1:47391" ||
            ctx.Request.Headers.Origin.Count != 1 || ctx.Request.Headers.Origin[0] != Origin ||
            ctx.Connection.RemoteIpAddress == null || !IPAddress.IsLoopback(ctx.Connection.RemoteIpAddress) ||
            Interlocked.CompareExchange(ref connecting, 1, 0) != 0)
        { ctx.Response.StatusCode = 403; return; }
        WebSocket? ws = null;
        bool owns = false;
        try
        {
            lock (gate) { if (locked || active != null || ((code == null || expires < DateTime.UtcNow) && !ResumeValid())) {ctx.Response.StatusCode = 403; return;} }
            ws = await ctx.WebSockets.AcceptWebSocketAsync();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            string raw = await Read(ws, 1024, timeout.Token);
            using var parsed = JsonDocument.Parse(raw);
            var m = parsed.RootElement;
            if (m.ValueKind != JsonValueKind.Object) return;
            int version = m.GetProperty("v").GetInt32();
            string? type = m.GetProperty("type").GetString();
            bool legacy = version == 1 && type == "pair" && m.EnumerateObject().Count() == 3;
            bool pair = version == 2 && type == "pair" && m.EnumerateObject().Count() == 4;
            bool resume = version == 2 && type == "resume" && m.EnumerateObject().Count() == 4;
            if (!legacy && !pair && !resume) return;
            byte[]? supplied = DecodeKey(m.GetProperty(resume ? "key" : "code").GetString());
            byte[]? next = null;
            byte[]? suppliedHash = null;
            try
            {
                if (supplied == null) return;
                if (!legacy)
                {
                    next = DecodeKey(m.GetProperty("next").GetString());
                    if (next == null || CryptographicOperations.FixedTimeEquals(supplied, next)) return;
                }
                if (resume) suppliedHash = SHA256.HashData(supplied);
                lock (gate)
                {
                    bool valid = resume
                        ? ResumeValid() && CryptographicOperations.FixedTimeEquals(resumeHash!, suppliedHash!)
                        : code != null && expires >= DateTime.UtcNow && CryptographicOperations.FixedTimeEquals(code, supplied);
                    if (!locked && active == null && valid)
                    {
                        ClearCode(); ClearResume();
                        if (next != null) { resumeHash = SHA256.HashData(next); resumeUntil = DateTime.MaxValue; }
                        active = ws; authenticated = false; owns = true;
                    }
                }
            }
            finally
            {
                if (supplied != null) CryptographicOperations.ZeroMemory(supplied);
                if (next != null) CryptographicOperations.ZeroMemory(next);
                if (suppliedHash != null) CryptographicOperations.ZeroMemory(suppliedHash);
            }
            if (!owns) return;
            await ws.SendAsync(Encoding.UTF8.GetBytes(legacy ? "{\"v\":1,\"type\":\"paired\"}" : "{\"v\":2,\"type\":\"paired\"}").AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
            lock (gate) { if (!ReferenceEquals(active, ws)) return; if (locked) { ClearResume(); return; } authenticated = true; }
            while (ws.State == WebSocketState.Open)
            {
                string message = await Read(ws, 128 * 1024, ctx.RequestAborted);
                if (message.Length == 0) break;
                if (!legacy && message == "{\"v\":2,\"type\":\"forget\"}")
                {
                    lock (gate) { if (ReferenceEquals(active, ws)) ClearResume(); }
                    break;
                }
                bool deliver; lock (gate) deliver = !locked && ReferenceEquals(active, ws);
                if (deliver) Message?.Invoke(message);
            }
        }
        catch { /* Fail closed; never log payloads. */ }
        finally
        {
            bool notify = false;
            lock (gate)
            {
                if (owns && ReferenceEquals(active, ws))
                {
                    active = null; authenticated = false; notify = true;
                    if (locked) ClearResume();
                    else if (resumeHash != null) resumeUntil = DateTime.UtcNow.Add(resumeGrace);
                }
            }
            ws?.Abort(); ws?.Dispose();
            Interlocked.Exchange(ref connecting, 0);
            if (notify) Disconnected?.Invoke();
        }
    }
    static async Task<string> Read(WebSocket ws, int max, CancellationToken ct)
    {
        using var stream = new MemoryStream();
        byte[] buffer = new byte[4096];
        while (true)
        {
            var received = await ws.ReceiveAsync(buffer.AsMemory(), ct);
            if (received.MessageType == WebSocketMessageType.Close) return "";
            if (received.MessageType != WebSocketMessageType.Text || stream.Length + received.Count > max) throw new InvalidDataException();
            stream.Write(buffer, 0, received.Count);
            if (received.EndOfMessage) return new UTF8Encoding(false, true).GetString(stream.ToArray());
        }
    }
    public Task<bool> Send(object payload) => SendCore(payload, false);
    public Task<bool> ClearSnapshot() => SendCore(new {v=1,type="clear",id=Guid.NewGuid().ToString("N")}, true);
    async Task<bool> SendCore(object payload, bool allowLocked)
    {
        WebSocket? ws; lock (gate) ws = !authenticated || (locked && !allowLocked) ? null : active;
        if (ws == null) return false;
        await sendGate.WaitAsync();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
            lock (gate) if ((locked && !allowLocked) || !ReferenceEquals(active,ws)) return false;
            if (ws.State != WebSocketState.Open) return false;
            await ws.SendAsync(JsonSerializer.SerializeToUtf8Bytes(payload).AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
            return true;
        }
        catch { ws.Abort(); return false; }
        finally { sendGate.Release(); }
    }
    public void Dispose() { Disconnect(); if (app != null) { try { using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(2)); app.StopAsync(stop.Token).GetAwaiter().GetResult(); } catch {} } }
}

