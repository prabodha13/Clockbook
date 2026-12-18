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
    byte[]? code;
    DateTime expires;
    int connecting;
    bool locked;
    public event Action<string>? Message;
    public event Action? Disconnected;
    public bool Connected { get { lock (gate) return active?.State == WebSocketState.Open; } }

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
        lock (gate) { locked = value; if (value) ClearCode(); }
    }
    void ClearCode() { if (code != null) CryptographicOperations.ZeroMemory(code); code = null; }
    public void Disconnect()
    {
        lock (gate) { ClearCode(); active?.Abort(); active = null; }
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
            lock (gate) { if (locked || active != null || code == null || expires < DateTime.UtcNow) {ctx.Response.StatusCode = 403; return;} }
            ws = await ctx.WebSockets.AcceptWebSocketAsync();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            string raw = await Read(ws, 1024, timeout.Token);
            using var parsed = JsonDocument.Parse(raw);
            var m = parsed.RootElement;
            if (m.ValueKind != JsonValueKind.Object || m.EnumerateObject().Count() != 3 ||
                m.GetProperty("v").GetInt32() != 1 || m.GetProperty("type").GetString() != "pair") return;
            string value = m.GetProperty("code").GetString() ?? "";
            if (value.Length != 64) return;
            byte[] supplied = Convert.FromHexString(value);
            lock (gate)
            {
                if (!locked && active == null && code != null && expires >= DateTime.UtcNow && CryptographicOperations.FixedTimeEquals(code, supplied))
                { ClearCode(); active = ws; owns = true; }
            }
            CryptographicOperations.ZeroMemory(supplied);
            if (!owns) return;
            await ws.SendAsync(Encoding.UTF8.GetBytes("{\"v\":1,\"type\":\"paired\"}").AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
            while (ws.State == WebSocketState.Open)
            {
                string message = await Read(ws, 128 * 1024, ctx.RequestAborted);
                if (message.Length == 0) break;
                bool deliver; lock (gate) deliver = !locked && ReferenceEquals(active, ws);
                if (deliver) Message?.Invoke(message);
            }
        }
        catch { /* Fail closed; never log payloads. */ }
        finally
        {
            bool notify = false;
            lock (gate) { if (owns && ReferenceEquals(active, ws)) { active = null; notify = true; } }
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
        WebSocket? ws; lock (gate) ws = locked && !allowLocked ? null : active;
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

