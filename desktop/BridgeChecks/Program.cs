using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using ClockBookQuickSwitch;

const string origin = "https://clockbook.up.railway.app";
const string address = "ws://127.0.0.1:47391/quick-switch";
using var bridge = new Bridge(TimeSpan.FromSeconds(10));
await bridge.Start();

static void Require(bool good, string name)
{
    if (!good) throw new Exception(name);
    Console.WriteLine("PASS: " + name);
}
static async Task<ClientWebSocket> Open(string source)
{
    var client = new ClientWebSocket();
    client.Options.SetRequestHeader("Origin", source);
    try { await client.ConnectAsync(new Uri(address), new CancellationTokenSource(3_000).Token); return client; }
    catch { client.Dispose(); throw; }
}
static async Task<string> Pair(ClientWebSocket socket, string code)
{
    using var timeout = new CancellationTokenSource(3_000);
    await socket.SendAsync(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new {v=1,type="pair",code})).AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
    byte[] buffer = new byte[1024];
    var received = await socket.ReceiveAsync(buffer.AsMemory(),timeout.Token);
    return Encoding.UTF8.GetString(buffer,0,received.Count);
}
static async Task<string> Handshake(ClientWebSocket socket, object payload)
{
    using var timeout = new CancellationTokenSource(3_000);
    await socket.SendAsync(JsonSerializer.SerializeToUtf8Bytes(payload).AsMemory(), WebSocketMessageType.Text, true, timeout.Token);
    byte[] buffer = new byte[1024];
    var received = await socket.ReceiveAsync(buffer.AsMemory(),timeout.Token);
    if (received.MessageType == WebSocketMessageType.Close || received.Count == 0) throw new WebSocketException();
    return Encoding.UTF8.GetString(buffer,0,received.Count);
}
static async Task WaitConnected(Bridge bridge)
{
    for (int i=0; i<50 && !bridge.Connected; i++) await Task.Delay(20);
    if (!bridge.Connected) throw new Exception("Handshake did not complete");
}
static string Key() => Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
static async Task<bool> Rejected(Func<Task> attempt)
{
    try { await attempt(); return false; }
    catch (WebSocketException) {return true;}
    catch (OperationCanceledException) {return true;}
}
static async Task WaitDisconnected(Bridge bridge)
{
    for (int i=0; i<50 && bridge.Connected; i++) await Task.Delay(20);
    await Task.Delay(100);
}
Require(await Rejected(async () => {using var client=await Open(origin);}),"no unsolicited connections before pairing");
string code = bridge.NewCode();
Require(code.Length == 64,"256-bit one-time code");
Require(await Rejected(async () => {using var client=await Open("https://untrusted.example");}),"wrong origin rejected");
await Task.Delay(100);
Require(await Rejected(async () => {using var client=await Open(origin); await Pair(client,new string('0',64));}),"incorrect pairing code rejected");
await Task.Delay(100);
using (var client=await Open(origin))
{
    Require(await Pair(client,code) == "{\"v\":1,\"type\":\"paired\"}","valid pairing accepted");
    await WaitConnected(bridge);
    Require(bridge.Connected,"single authenticated socket");
    Require(await Rejected(async () => {using var other=await Open(origin);}),"second connection rejected");
    var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
    bridge.Message += m => tcs.TrySetResult(m);
    await client.SendAsync(Encoding.UTF8.GetBytes("test-response").AsMemory(),WebSocketMessageType.Text,true,CancellationToken.None);
    Require(await tcs.Task.WaitAsync(TimeSpan.FromSeconds(3)) == "test-response","paired messages relayed");
    Require(await bridge.Send(new {v=1,type="test"}),"companion can send only to paired socket");
    byte[] buffer=new byte[256];
    var received=await client.ReceiveAsync(buffer.AsMemory(),new CancellationTokenSource(3_000).Token);
    Require(Encoding.UTF8.GetString(buffer,0,received.Count).Contains("\"type\":\"test\""),"browser receives message");
    bridge.SetLocked(true);
    Require(bridge.Connected,"normal lock retains already paired socket");
    Require(!await bridge.Send(new {v=1,type="act"}),"no task actions sent during lock");
    Require(await bridge.ClearSnapshot(),"snapshot clear can be sent during lock");
    received=await client.ReceiveAsync(buffer.AsMemory(),new CancellationTokenSource(3_000).Token);
    Require(Encoding.UTF8.GetString(buffer,0,received.Count).Contains("\"type\":\"clear\""),"browser receives snapshot clear during lock");
    bridge.SetLocked(false);
    Require(await bridge.Send(new {v=1,type="read"}),"unlock allows fresh read on same connection");
    received=await client.ReceiveAsync(buffer.AsMemory(),new CancellationTokenSource(3_000).Token);
    Require(Encoding.UTF8.GetString(buffer,0,received.Count).Contains("\"type\":\"read\""),"browser receives fresh read after unlock");
    client.Abort();
}
await WaitDisconnected(bridge);
Require(!bridge.Connected,"browser socket close disconnects companion");
Require(await Rejected(async () => {using var client=await Open(origin);await Pair(client,code);}),"used code cannot reconnect");
string unused = bridge.NewCode();
bridge.SetLocked(true);
Require(await Rejected(async () => {using var client=await Open(origin);}),"new pairing blocked while locked");
bridge.SetLocked(false);
Require(await Rejected(async () => {using var client=await Open(origin);await Pair(client,unused);}),"unused pre-lock pairing code revoked");
string code2 = bridge.NewCode(), key1 = Key(), key2 = Key(), key3 = Key();
using (var client = await Open(origin))
{
    Require(await Handshake(client,new {v=2,type="pair",code=code2,next=key1}) == "{\"v\":2,\"type\":\"paired\"}","resumable pairing accepted");
    await WaitConnected(bridge);
    client.Abort();
}
await WaitDisconnected(bridge);
Require(!bridge.Connected && bridge.ReconnectPending,"reload grace retains only reconnect credential");
Require(await Rejected(async () => {using var client=await Open("https://untrusted.example");}),"resume origin restriction retained");
await Task.Delay(100);
Require(await Rejected(async () => {using var client=await Open(origin); await Handshake(client,new {v=2,type="resume",key=Key(),next=key2});}),"wrong resume key rejected");
await Task.Delay(100);
using (var client=await Open(origin))
{
    Require(await Handshake(client,new {v=2,type="resume",key=key1,next=key2}) == "{\"v\":2,\"type\":\"paired\"}","reload reconnect succeeds");
    await WaitConnected(bridge);
    Require(await Rejected(async () => {using var other=await Open(origin);}),"resumable connection remains exclusive");
    client.Abort();
}
await WaitDisconnected(bridge);
Require(await Rejected(async () => {using var client=await Open(origin); await Handshake(client,new {v=2,type="resume",key=key1,next=key3});}),"previous resume key cannot be replayed");
await Task.Delay(100);
using (var client=await Open(origin))
{
    Require(await Handshake(client,new {v=2,type="resume",key=key2,next=key3}) == "{\"v\":2,\"type\":\"paired\"}","rotated key supports second refresh");
    await WaitConnected(bridge);
    await client.SendAsync(Encoding.UTF8.GetBytes("{\"v\":2,\"type\":\"forget\"}").AsMemory(),WebSocketMessageType.Text,true,CancellationToken.None);
    await WaitDisconnected(bridge);
}
Require(!bridge.ReconnectPending,"explicit browser disconnect revokes resume key");
Require(await Rejected(async () => {using var client=await Open(origin); await Handshake(client,new {v=2,type="resume",key=key3,next=Key()});}),"forgotten key rejected");
await Task.Delay(100);
string lockCode=bridge.NewCode(), lockKey=Key();
using (var client=await Open(origin))
{
    await Handshake(client,new {v=2,type="pair",code=lockCode,next=lockKey});
    await WaitConnected(bridge); client.Abort();
}
await WaitDisconnected(bridge);
bridge.SetLocked(true); bridge.SetLocked(false);
Require(!bridge.ReconnectPending,"lock while disconnected revokes resume grace");
Require(await Rejected(async () => {using var client=await Open(origin); await Handshake(client,new {v=2,type="resume",key=lockKey,next=Key()});}),"pre-lock reconnect key rejected");
await Task.Delay(100);
string expiringCode=bridge.NewCode(), expiringKey=Key();
using (var client=await Open(origin))
{
    await Handshake(client,new {v=2,type="pair",code=expiringCode,next=expiringKey});
    await WaitConnected(bridge); client.Abort();
}
await WaitDisconnected(bridge);
await Task.Delay(10200);
Require(!bridge.ReconnectPending,"reconnect window expires");
Require(await Rejected(async () => {using var client=await Open(origin); await Handshake(client,new {v=2,type="resume",key=expiringKey,next=Key()});}),"expired resume key rejected");
Console.WriteLine("Bridge checks passed.");
