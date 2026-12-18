using System.Security.Cryptography;
using System.Text.Json;

namespace ClockBookQuickSwitch;

internal sealed record UpdateManifest(Version Version, byte[] Hash, long Bytes)
{
    internal const long MaxBytes = 350L * 1024 * 1024;
    internal static UpdateManifest? Verify(byte[] envelope, string publicKey, Version installed)
    {
        try {
            if (envelope.Length > 8192) return null;
            using var doc = JsonDocument.Parse(envelope);
            byte[] payload = Convert.FromBase64String(doc.RootElement.GetProperty("payload").GetString()!);
            byte[] signature = Convert.FromBase64String(doc.RootElement.GetProperty("signature").GetString()!);
            using var rsa = RSA.Create();
            byte[] key = Convert.FromBase64String(publicKey);
            rsa.ImportSubjectPublicKeyInfo(key, out int read);
            if (read != key.Length || rsa.KeySize < 2048 || !rsa.VerifyData(payload, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1)) return null;
            using var data = JsonDocument.Parse(payload);
            var m = data.RootElement;
            if (m.GetProperty("format").GetInt32() != 1 || !Version.TryParse(m.GetProperty("version").GetString(), out var version) ||
                version.Build < 0 || version.Revision != -1 || version <= new Version(installed.Major,installed.Minor,Math.Max(0,installed.Build))) return null;
            byte[] hash = Convert.FromHexString(m.GetProperty("sha256").GetString()!);
            long size = m.GetProperty("bytes").GetInt64();
            if (hash.Length != 32 || size <= 0 || size > MaxBytes) return null;
            return new(version,hash,size);
        } catch { return null; }
    }
}
