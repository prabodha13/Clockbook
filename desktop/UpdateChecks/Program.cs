using System.Security.Cryptography;
using System.Text.Json;
using ClockBookQuickSwitch;
using var rsa = RSA.Create(2048);
using var other = RSA.Create(2048);
var key = Convert.ToBase64String(rsa.ExportSubjectPublicKeyInfo());
var installed = new Version(1,1,1);
byte[] Envelope(string version, long size = 123, bool tamper = false, RSA? signer = null, string? hash = null) {
    var payload = JsonSerializer.SerializeToUtf8Bytes(new {format=1,version,sha256=hash??new string('a',64),bytes=size});
    var sig = (signer??rsa).SignData(payload,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
    if (tamper) payload[0] ^= 1;
    return JsonSerializer.SerializeToUtf8Bytes(new {payload=Convert.ToBase64String(payload),signature=Convert.ToBase64String(sig)});
}
void Check(bool ok,string label) { if (!ok) throw new Exception(label); Console.WriteLine("PASS "+label); }
Check(UpdateManifest.Verify(Envelope("1.1.2"),key,installed)?.Bytes==123,"valid newer signed update");
Check(UpdateManifest.Verify(Envelope("1.1.1"),key,installed)==null,"reject same version");
Check(UpdateManifest.Verify(Envelope("1.0.9"),key,installed)==null,"reject rollback");
Check(UpdateManifest.Verify(Envelope("1.1.2",tamper:true),key,installed)==null,"reject modified payload");
Check(UpdateManifest.Verify(Envelope("1.1.2",signer:other),key,installed)==null,"reject unapproved signer");
Check(UpdateManifest.Verify(Envelope("1.1.2",size:UpdateManifest.MaxBytes+1),key,installed)==null,"reject oversized installer");
Check(UpdateManifest.Verify(Envelope("1.1.2",hash:"bad"),key,installed)==null,"reject invalid hash");
Check(UpdateManifest.Verify(Envelope("1.1.2.4"),key,installed)==null,"reject nonstandard version");
Check(UpdateManifest.Verify(new byte[8193],key,installed)==null,"reject oversized manifest");

var target = new TaskRow("a","Client","Task","paused",10,false,"");
var running = new TaskRow("b","Client","Other","running",20,false,"");
var intent = new RefreshIntent(target,running,false);
Check(intent.Matches(target,running with {elapsed=25}),"background refresh accepts unchanged chosen action");
Check(!intent.Matches(target with {status="running"},running),"reject changed action");
Check(!intent.Matches(target with {blocked=true},running),"reject newly blocked action");
Check(!intent.Matches(target with {id="c"},running),"reject changed selection");
Check(!intent.Matches(target,running with {id="c"}),"reject changed running task");
Check(!intent.Matches(target,null),"reject ended running task");
Check(!intent.Matches(null,running),"reject removed task");
