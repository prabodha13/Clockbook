using System.Diagnostics;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace ClockBookQuickSwitch;

internal static class Updater
{
    static readonly Uri Origin = new("https://clockbook.up.railway.app");
    static readonly string Key = Assembly.GetExecutingAssembly().GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a=>a.Key=="ClockBookUpdatePublicKey")?.Value ?? "";
    internal static bool Enabled => Key.Length > 0;
    static readonly HttpClient Client = new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { Timeout = TimeSpan.FromMinutes(10) };
    static readonly HashSet<string> AssetHosts = new(StringComparer.OrdinalIgnoreCase) { "release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com" };
    static bool SafeAsset(Uri uri) => uri.IsAbsoluteUri && uri.Scheme=="https" && uri.Port==443 && uri.UserInfo=="" && AssetHosts.Contains(uri.IdnHost);
    internal static async Task<Package?> Fetch()
    {
        if (!Enabled) return null;
        using var cts = new CancellationTokenSource(TimeSpan.FromMinutes(10));
        var ct = cts.Token;
        using var response = await Client.GetAsync(new Uri(Origin,"/api/quick-switch/update"),HttpCompletionOption.ResponseHeadersRead,ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        response.EnsureSuccessStatusCode();
        using var src = await response.Content.ReadAsStreamAsync(ct);
        using var buffer = new MemoryStream();
        byte[] chunk = new byte[8192];
        int count;
        while ((count=await src.ReadAsync(chunk,ct))>0) { if (buffer.Length+count>8192) throw new InvalidDataException(); buffer.Write(chunk,0,count); }
        var installed = Assembly.GetExecutingAssembly().GetName().Version!;
        var m = UpdateManifest.Verify(buffer.ToArray(),Key,installed);
        if (m==null) return null;
        using var initial = await Client.GetAsync(new Uri(Origin,"/api/quick-switch/installer?version="+m.Version),HttpCompletionOption.ResponseHeadersRead,ct);
        HttpResponseMessage? redirected = null;
        string? dir = null;
        FileStream? locked = null;
        try {
            var binary = initial;
            if (initial.StatusCode == HttpStatusCode.Found) {
                var target = initial.Headers.Location;
                if (target==null || !SafeAsset(target)) throw new InvalidDataException();
                binary = redirected = await Client.GetAsync(target,HttpCompletionOption.ResponseHeadersRead,ct);
            }
            binary.EnsureSuccessStatusCode();
            if (binary.Content.Headers.ContentLength is long len && len!=m.Bytes) throw new InvalidDataException();
            dir = Path.Combine(Path.GetTempPath(),"ClockBookUpdate-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            string path = Path.Combine(dir,"ClockBookQuickSwitchSetup.exe");
            using (var output = new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
            using (var download = await binary.Content.ReadAsStreamAsync(ct))
            using (var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256)) {
                long total=0;
                while ((count=await download.ReadAsync(chunk,ct))>0) {
                    total+=count; if (total>m.Bytes) throw new InvalidDataException();
                    hash.AppendData(chunk,0,count); await output.WriteAsync(chunk.AsMemory(0,count),ct);
                }
                if (total!=m.Bytes || !CryptographicOperations.FixedTimeEquals(hash.GetHashAndReset(),m.Hash)) throw new InvalidDataException();
            }
            locked = File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read);
            // Recheck the final file while holding a read lock, then validate Windows publisher trust.
            if (!CryptographicOperations.FixedTimeEquals(SHA256.HashData(locked),m.Hash) || !Trusted(path)) throw new InvalidDataException();
            var package = new Package(dir,path,locked);
            locked=null; dir=null;
            return package;
        } finally { redirected?.Dispose(); locked?.Dispose(); if (dir!=null) try { Directory.Delete(dir,true); } catch {} }
    }
    internal sealed class Package(string dir,string path,FileStream locked) : IDisposable
    {
        bool launched;
        internal void Launch()
        {
            using var process = Process.Start(new ProcessStartInfo(path,"/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS /SP-") { UseShellExecute=false }) ?? throw new InvalidOperationException();
            launched=true;
        }
        public void Dispose() {
            locked.Dispose();
            if (!launched) try { Directory.Delete(dir,true); } catch {}
        }
    }
    [StructLayout(LayoutKind.Sequential)]
    struct FileInfo { public uint size; public IntPtr path, handle, subject; }
    [StructLayout(LayoutKind.Sequential)]
    struct TrustData {
        public uint size; public IntPtr policy,sip; public uint ui,revocation,choice; public IntPtr file;
        public uint state; public IntPtr stateData,url; public uint flags,context; public IntPtr signatureSettings;
    }
    [DllImport("wintrust.dll",ExactSpelling=true)]
    static extern int WinVerifyTrust(IntPtr hwnd,ref Guid action,ref TrustData data);
    static bool Trusted(string path)
    {
        var action = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
        IntPtr name=Marshal.StringToCoTaskMemUni(path), file=Marshal.AllocHGlobal(Marshal.SizeOf<FileInfo>());
        var data=new TrustData {size=(uint)Marshal.SizeOf<TrustData>(),ui=2,revocation=1,choice=1,file=file,state=1,flags=0x80};
        try {
            Marshal.StructureToPtr(new FileInfo {size=(uint)Marshal.SizeOf<FileInfo>(),path=name},file,false);
            return WinVerifyTrust(new IntPtr(-1),ref action,ref data)==0;
        } finally {
            data.state=2; WinVerifyTrust(new IntPtr(-1),ref action,ref data);
            Marshal.FreeHGlobal(file); Marshal.FreeCoTaskMem(name);
        }
    }
}
