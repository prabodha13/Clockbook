using System.Net.WebSockets;
using System.Drawing;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using ClockBookQuickSwitch;

const string origin = "https://clockbook.up.railway.app";
const string address = "ws://127.0.0.1:47391/quick-switch";
string trustPath=Path.Combine(Path.GetTempPath(),"ClockBookBridgeCheck-"+Guid.NewGuid().ToString("N"),"device.dat");
var trust=new RememberedDevice(trustPath);
using var bridge = new Bridge(TimeSpan.FromSeconds(10),trust);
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
// Layout regressions run on the same Windows runner before signing the installer.
Require(QuickSwitchLayout.TimerHeight(34,76,false,false,false)==34,"idle timer uses compact height");
Require(QuickSwitchLayout.TimerHeight(34,76,true,false,false)==76,"running timer expands");
Require(QuickSwitchLayout.TimerHeight(34,76,false,true,true)==76,"confirmation refresh keeps timer panel stable");
Require(QuickSwitchLayout.TimerHeight(34,76,false,false,true)==34,"paused timer releases list space");
Require(QuickSwitchLayout.ShowTaskSkeleton(true,true,false,false),"connected initial load uses task skeleton");
Require(QuickSwitchLayout.ShowTaskSkeleton(true,false,false,true),"unresolved empty search uses task skeleton");
Require(!QuickSwitchLayout.ShowTaskSkeleton(true,false,true,true),"existing search results stay visible while refreshing");
Require(!QuickSwitchLayout.ShowTaskSkeleton(true,false,false,false),"confirmed empty list does not blink on passive refresh");
Require(!QuickSwitchLayout.ShowTaskSkeleton(false,true,false,true),"disconnected state never shows skeleton");
Require(QuickSwitchLayout.RowHeight(32,15,2,8,51)==57,"task row reserves two title lines and detail");
Require(QuickSwitchLayout.RowHeight(400,100,2,8,51)==255,"WinForms row height limit");
Require(QuickSwitchLayout.WrapTitle("Short title",s=>s.Length<=20)==("Short title",""),"short task title remains on one line");
Require(QuickSwitchLayout.WrapTitle("Checking Karbon and clearing comments",s=>s.Length<=20)==("Checking Karbon and","clearing comments"),"long task title wraps on a word boundary");
Require(QuickSwitchLayout.WrapTitle("12345678901234567890",s=>s.Length<=10)==("1234567890","1234567890"),"unbroken task title wraps");
Require(QuickSwitchLayout.WrapTitle("A😀BC",s=>s.Length<=3)==("A😀","BC"),"task title never splits a surrogate pair");
Require(QuickSwitchLayout.WrapTitle("A\r\nB",s=>s.Length<=4)==("A  B",""),"embedded newline is rendered safely");
Require(QuickSwitchLayout.TimeLabel(3660)=="1h 01m" && QuickSwitchLayout.TimeLabel(0)=="0m","compact recorded time labels");
Require(QuickSwitchLayout.FitHeight(260,64,0,320,800)==324,"empty state fits one message row");
Require(QuickSwitchLayout.FitHeight(260,64,3,320,800)==452,"three tasks fit naturally");
Require(QuickSwitchLayout.FitHeight(260,64,30,320,800)==644,"long lists fit six rows and scroll");
Require(QuickSwitchLayout.FitHeight(260,64,30,320,500)==500,"auto fit stays inside working area");
Require(QuickSwitchLayout.ResizeHit(0,0,600,470,7)==13 && QuickSwitchLayout.ResizeHit(599,469,600,470,7)==17,"client corner resize handles");
Require(QuickSwitchLayout.ResizeHit(0,200,600,470,7)==10 && QuickSwitchLayout.ResizeHit(300,469,600,470,7)==15,"client edge resize handles");
Require(QuickSwitchLayout.ResizeHit(300,200,600,470,7)==0 && QuickSwitchLayout.ResizeHit(-1,200,600,470,7)==0,"interior and outside do not resize");
var originalWindow=new Rectangle(200,150,600,470);
var workArea=new Rectangle(0,0,1200,800);
var minimumWindow=new Size(460,350);
Require(QuickSwitchLayout.ResizeBounds(originalWindow,10,500,0,minimumWindow,workArea)==new Rectangle(340,150,460,470),"left edge anchors right and respects minimum");
Require(QuickSwitchLayout.ResizeBounds(originalWindow,17,900,900,minimumWindow,workArea)==new Rectangle(200,150,1000,650),"bottom-right edge stops at the work area");
Require(QuickSwitchLayout.ResizeBounds(originalWindow,13,-500,-500,minimumWindow,workArea)==new Rectangle(0,0,800,620),"top-left edge anchors bottom-right");
Require(QuickSwitchLayout.ResizeBounds(originalWindow,15,300,-500,minimumWindow,workArea)==new Rectangle(200,150,600,350),"bottom resize changes only height");
Require(QuickSwitchLayout.ResizeBounds(new Rectangle(-900,40,600,470),10,-500,0,minimumWindow,new Rectangle(-1200,0,1200,800))==new Rectangle(-1200,40,900,470),"negative monitor coordinates supported");
Require(QuickSwitchLayout.ClampLocation(new Point(1150,750),new Size(600,470),workArea)==new Point(600,330),"restore bounds clamp to working area");
Require(QuickSwitchLayout.ClampLocation(new Point(-2000,30),new Size(600,470),new Rectangle(-1200,0,1200,800))==new Point(-1200,30),"restore works on negative-coordinate monitor");
Require(QuickSwitchLayout.ClockLabel(3661)=="01:01:01" && QuickSwitchLayout.ClockLabel(0)=="00:00:00","separate live clock label");
Require(QuickSwitchLayout.ActionLabel("todo",false,false)=="Start task" && QuickSwitchLayout.ActionLabel("paused",false,false)=="Resume task","explicit task action labels");
Require(QuickSwitchLayout.ActionLabel("paused",false,true)=="Switch task" && QuickSwitchLayout.ActionLabel("running",false,false)=="Pause task" && QuickSwitchLayout.ActionLabel("todo",true,true)=="Action unavailable","switch, pause and blocked labels");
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
// Remembered-device tests run on the Windows CI runner with real current-user DPAPI.
if (OperatingSystem.IsWindows())
{
    Require(Convert.ToHexString(RememberedDevice.Proof(Convert.FromHexString(new string('a',64)),"enroll","server",new string('1',64),new string('2',64))).ToLowerInvariant()=="0a6c0154cb31b8cb3a91825c4b47199b322b023e36e88dc24caf1a59d92b5c17","browser/native HMAC protocol vector");
    await Task.Delay(100);
    string optIn=bridge.NewCode();
    byte[] codeBytes=Convert.FromHexString(optIn), remembered;
    using (var client=await Open(origin))
    {
        var c=Key().ToLowerInvariant();
        using var challenge=JsonDocument.Parse(await Handshake(client,new {v=3,type="enroll",client=c}));
        string server=challenge.RootElement.GetProperty("server").GetString()!;
        string serverProof=challenge.RootElement.GetProperty("proof").GetString()!;
        Require(CryptographicOperations.FixedTimeEquals(Convert.FromHexString(serverProof),RememberedDevice.Proof(codeBytes,"enroll","server",c,server)),"enrollment authenticates desktop to browser");
        var proof=Convert.ToHexString(RememberedDevice.Proof(codeBytes,"enroll","client",c,server)).ToLowerInvariant();
        remembered=RememberedDevice.Proof(codeBytes,"enroll","key",c,server);
        Require(await Handshake(client,new {v=3,type="proof",proof}) == "{\"v\":3,\"type\":\"paired\"}","remembered enrollment accepted");
        await WaitConnected(bridge);
        client.Abort();
    }
    CryptographicOperations.ZeroMemory(codeBytes);
    await WaitDisconnected(bridge);
    Require(!bridge.Connected && !bridge.ReconnectPending,"remembered browser disconnect does not keep session open or defer updates");
    Require(File.ReadAllBytes(trustPath).Length>40 && File.ReadAllBytes(trustPath).AsSpan().IndexOf(remembered.AsSpan())<0,"DPAPI stores protected device record");
    var reopened=new RememberedDevice(trustPath).Read();
    Require(reopened!=null && CryptographicOperations.FixedTimeEquals(remembered,reopened),"remembered key survives native process storage reopen");
    CryptographicOperations.ZeroMemory(reopened!);
    string oldProof;
    using (var client=await Open(origin))
    {
        var c=Key().ToLowerInvariant();
        using var challenge=JsonDocument.Parse(await Handshake(client,new {v=3,type="remember",client=c}));
        string server=challenge.RootElement.GetProperty("server").GetString()!;
        Require(CryptographicOperations.FixedTimeEquals(Convert.FromHexString(challenge.RootElement.GetProperty("proof").GetString()!),RememberedDevice.Proof(remembered,"remember","server",c,server)),"desktop proves remembered key");
        oldProof=Convert.ToHexString(RememberedDevice.Proof(remembered,"remember","client",c,server)).ToLowerInvariant();
        Require(await Handshake(client,new {v=3,type="proof",proof=oldProof})=="{\"v\":3,\"type\":\"paired\"}","remembered connection requires fresh proof");
        await WaitConnected(bridge); client.Abort();
    }
    await WaitDisconnected(bridge);
    Require(await Rejected(async()=>{using var client=await Open("https://untrusted.example");}),"remembered connection retains origin restriction");
    await Task.Delay(100);
    Require(await Rejected(async()=>{
        using var client=await Open(origin);
        await Handshake(client,new {v=3,type="remember",client=Key().ToLowerInvariant()});
        await Handshake(client,new {v=3,type="proof",proof=oldProof});
    }),"remembered proof cannot be replayed");
    await Task.Delay(100);
    bridge.SetLocked(true);
    Require(await Rejected(async()=>{using var client=await Open(origin);}),"remembered connection blocked while locked");
    bridge.SetLocked(false);
    await Task.Delay(100);
    using (var client=await Open(origin))
    {
        var c=Key().ToLowerInvariant();
        using var challenge=JsonDocument.Parse(await Handshake(client,new {v=3,type="remember",client=c}));
        string server=challenge.RootElement.GetProperty("server").GetString()!;
        var proof=Convert.ToHexString(RememberedDevice.Proof(remembered,"remember","client",c,server)).ToLowerInvariant();
        await Handshake(client,new {v=3,type="proof",proof});
        await WaitConnected(bridge);
        await client.SendAsync(Encoding.UTF8.GetBytes("{\"v\":3,\"type\":\"forget-device\"}").AsMemory(),WebSocketMessageType.Text,true,CancellationToken.None);
        await WaitDisconnected(bridge);
    }
    Require(!File.Exists(trustPath),"authenticated browser forget deletes protected credential");
    // Exercise the tray's independent offline revocation as well.
    trust.Save(remembered);
    bridge.ForgetDevice();
    Require(!File.Exists(trustPath),"tray forget deletes protected credential");
    Require(await Rejected(async()=>{using var client=await Open(origin);}),"forgotten remembered credential cannot reconnect");
    CryptographicOperations.ZeroMemory(remembered);
    Directory.Delete(Path.GetDirectoryName(trustPath)!);
}
Console.WriteLine("Bridge checks passed.");
