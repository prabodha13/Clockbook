using System.Buffers.Binary;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace ClockBookQuickSwitch;

// One remembered browser per Windows user. No ClockBook credentials or task data.
internal sealed class RememberedDevice(string path)
{
    internal static RememberedDevice Default() => new(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "ClockBookQuickSwitch", "remembered-device.dat"));
    internal static readonly TimeSpan Lifetime = TimeSpan.FromDays(90);
    internal bool Exists => File.Exists(path);
    internal byte[]? Read()
    {
        byte[]? raw = null;
        try
        {
            if (!File.Exists(path) || new System.IO.FileInfo(path).Length > 4096) return null;
            raw = Protect(File.ReadAllBytes(path), false);
            if (raw.Length != 40 || BinaryPrimitives.ReadInt64LittleEndian(raw) <= DateTime.UtcNow.Ticks) return null;
            return raw.AsSpan(8,32).ToArray();
        }
        catch { return null; }
        finally { if (raw != null) CryptographicOperations.ZeroMemory(raw); }
    }
    internal void Save(byte[] key)
    {
        if (key.Length != 32) throw new InvalidDataException();
        byte[] raw = new byte[40];
        string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            BinaryPrimitives.WriteInt64LittleEndian(raw, DateTime.UtcNow.Add(Lifetime).Ticks);
            key.CopyTo(raw,8);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllBytes(tmp, Protect(raw,true));
            File.Move(tmp,path,true);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(raw);
            try { File.Delete(tmp); } catch {}
        }
    }
    internal void Forget() => File.Delete(path);
    internal static byte[] Proof(byte[] key, string mode, string side, string client, string server) =>
        HMACSHA256.HashData(key, Encoding.UTF8.GetBytes($"clockbook-device-v3|{mode}|{side}|{client}|{server}"));
    [StructLayout(LayoutKind.Sequential)]
    struct Blob { public int Size; public IntPtr Data; }
    [DllImport("crypt32.dll", SetLastError=true, CharSet=CharSet.Unicode, ExactSpelling=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    static extern bool CryptProtectData(ref Blob input, string? description, IntPtr entropy, IntPtr reserved, IntPtr prompt, uint flags, out Blob output);
    [DllImport("crypt32.dll", SetLastError=true, CharSet=CharSet.Unicode, ExactSpelling=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    static extern bool CryptUnprotectData(ref Blob input, IntPtr description, IntPtr entropy, IntPtr reserved, IntPtr prompt, uint flags, out Blob output);
    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr memory);
    static byte[] Protect(byte[] input, bool encrypt)
    {
        var pinned = GCHandle.Alloc(input, GCHandleType.Pinned);
        Blob output = default;
        try
        {
            var blob = new Blob {Size=input.Length,Data=pinned.AddrOfPinnedObject()};
            // CRYPTPROTECT_UI_FORBIDDEN, current-user protection (not machine-wide).
            bool ok = encrypt
                ? CryptProtectData(ref blob, null, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero,1,out output)
                : CryptUnprotectData(ref blob, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero,1,out output);
            if (!ok || output.Size <= 0 || output.Size > 4096) throw new Win32Exception(Marshal.GetLastWin32Error());
            byte[] result = new byte[output.Size];
            Marshal.Copy(output.Data,result,0,result.Length);
            return result;
        }
        finally
        {
            if (output.Data != IntPtr.Zero)
            {
                if (output.Size > 0 && output.Size <= 4096)
                    for (int i=0;i<output.Size;i++) Marshal.WriteByte(output.Data,i,0);
                LocalFree(output.Data);
            }
            pinned.Free();
        }
    }
}
