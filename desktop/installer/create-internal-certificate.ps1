# Run locally on a company-authorised administrator workstation, NOT GitHub CI.
# Creates private material only on that computer, outside the repository.
param([string]$OutputDir = (Join-Path $env:LOCALAPPDATA "ClockBookSigningPrivate"))
$ErrorActionPreference = "Stop"
if ($env:GITHUB_ACTIONS -eq 'true' -or $env:OS -ne 'Windows_NT') { throw "Run only on an authorised local Windows workstation." }
if (Test-Path -LiteralPath $OutputDir) { throw "Output directory already exists. Do not create or replace a signing key accidentally." }
$confirm = Read-Host "Confirm you are authorised to create the internal ClockBook company signing key (type YES)"
if ($confirm -cne 'YES') { throw "Cancelled" }
$password = Read-Host "Enter a strong unique password for the encrypted PFX (retain it securely)" -AsSecureString
if ($password.Length -lt 16) { throw "Use at least 16 characters" }
New-Item -ItemType Directory -Path $OutputDir | Out-Null
$cert = New-SelfSignedCertificate -Type Custom -Subject 'CN=ClockBook Internal Code Signing' `
    -CertStoreLocation 'Cert:\CurrentUser\My' -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 `
    -KeyUsage DigitalSignature -KeyExportPolicy ExportableEncrypted -NotAfter (Get-Date).AddYears(2) `
    -TextExtension @('2.5.29.19={hex}3000','2.5.29.37={text}1.3.6.1.5.5.7.3.3')
$publicPath = Join-Path $OutputDir 'ClockBook-Public.cer'
$pfxPath = Join-Path $OutputDir 'ClockBook-Private.pfx'
Export-Certificate -Cert $cert -FilePath $publicPath | Out-Null
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $password -ChainOption EndEntityCertOnly -CryptoAlgorithmOption AES256_SHA256 | Out-Null
# Windows PowerShell 5.1 has no ExportSubjectPublicKeyInfo(). Construct the
# standard RSA SubjectPublicKeyInfo from the public DER RSAPublicKey, never private material.
function DerLength([int]$length) {
    if ($length -lt 128) { return ,[byte[]]@($length) }
    $bytes = [Collections.Generic.List[byte]]::new()
    while ($length -gt 0) { $bytes.Insert(0,[byte]($length -band 255)); $length = $length -shr 8 }
    return ,[byte[]](@([byte](128 + $bytes.Count)) + $bytes.ToArray())
}
function Der([byte]$tag,[byte[]]$value) {
    return ,[byte[]](@($tag) + (DerLength $value.Length) + $value)
}
if ($cert.PublicKey.Oid.Value -ne '1.2.840.113549.1.1.1') { throw "Expected RSA code-signing certificate" }
$algorithm = [byte[]]@(0x30,0x0d,0x06,0x09,0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01,0x05,0x00)
$bitString = Der 0x03 ([byte[]](@(0) + $cert.PublicKey.EncodedKeyValue.RawData))
$spki = Der 0x30 ([byte[]]($algorithm + $bitString))
[IO.File]::WriteAllText((Join-Path $OutputDir 'ClockBook-Update-Public-Key.txt'),[Convert]::ToBase64String($spki))
[IO.File]::WriteAllText((Join-Path $OutputDir 'ClockBook-Public-Certificate-Base64.txt'),[Convert]::ToBase64String($cert.RawData))
Write-Host "Certificate created: $OutputDir"
Write-Host "Public certificate SHA256: $((Get-FileHash -LiteralPath $publicPath -Algorithm SHA256).Hash)"
Write-Host "Keep the PFX and its password private. Only the CER is deployed to company devices. No certificate trust was changed."
