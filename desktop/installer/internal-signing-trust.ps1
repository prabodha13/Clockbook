# The trusted certificate is never installed by ClockBook itself. This helper
# operates ONLY on disposable GitHub-hosted Windows build/release runners.
function Initialize-ClockBookInternalTrust {
    param([string]$PublicCertificateBase64, [string]$PinnedPublicKey)
    if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or !$IsWindows) {
        throw "Internal signing trust setup is restricted to GitHub-hosted Windows runners"
    }
    if (!$PublicCertificateBase64 -or !$PinnedPublicKey) { throw "Internal public certificate or pin is missing" }
    $bytes = [Convert]::FromBase64String($PublicCertificateBase64)
    if ($bytes.Length -gt 16384) { throw "Invalid internal certificate" }
    $cert = [Security.Cryptography.X509Certificates.X509Certificate2]::new($bytes)
    if ($cert.HasPrivateKey -or [Convert]::ToBase64String($cert.RawData) -cne $PublicCertificateBase64) {
        throw "Expected exactly one public DER certificate, never a private key"
    }
    if ([Convert]::ToBase64String($cert.SubjectName.RawData) -cne [Convert]::ToBase64String($cert.IssuerName.RawData)) {
        throw "This internal mode requires a dedicated self-signed leaf certificate"
    }
    if ($cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -le (Get-Date)) { throw "Internal certificate is outside its validity period" }
    $basic = @($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.19' })
    $eku = @($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' })
    $usage = @($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.15' })
    if ($basic.Count -ne 1 -or $eku.Count -ne 1 -or $usage.Count -ne 1) { throw "Missing required leaf code-signing constraints" }
    $constraints = [Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($basic[0],$basic[0].Critical)
    $purposes = [Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku[0],$eku[0].Critical)
    $keyUsage = [Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($usage[0],$usage[0].Critical)
    if ($constraints.CertificateAuthority -or $purposes.EnhancedKeyUsages.Count -ne 1 -or
        $purposes.EnhancedKeyUsages[0].Value -ne '1.3.6.1.5.5.7.3.3' -or
        $keyUsage.KeyUsages -ne [Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature) {
        throw "Certificate must be a non-CA, digital-signature-only code signing certificate"
    }
    $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($cert)
    try {
        if (!$rsa -or $rsa.KeySize -lt 2048 -or [Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo()) -cne $PinnedPublicKey) {
            throw "Internal certificate does not match approved update pin"
        }
    } finally { if ($rsa) { $rsa.Dispose() } }
    # Add only this explicitly pinned, purpose-limited public leaf. Runner is
    # disposable; never make a certificate-trust change on employee computers.
    foreach ($name in @('Root','TrustedPublisher')) {
        $store = [Security.Cryptography.X509Certificates.X509Store]::new($name,[Security.Cryptography.X509Certificates.StoreLocation]::LocalMachine)
        try {
            $store.Open([Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)
            $store.Add($cert)
        } finally { $store.Dispose() }
    }
    return $cert
}

function Assert-ClockBookSignedRelease {
    param([string]$Installer,[string]$Manifest,[string]$Version,[string]$PinnedPublicKey,[string]$ExpectedInternalThumbprint)
    $sig = Get-AuthenticodeSignature -LiteralPath $Installer
    if ($sig.Status -ne 'Valid' -or !$sig.SignerCertificate) { throw "Installer Authenticode verification failed" }
    if ($ExpectedInternalThumbprint -and $sig.SignerCertificate.Thumbprint -ne $ExpectedInternalThumbprint) { throw "Unexpected internal installer signer" }
    $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($sig.SignerCertificate)
    try {
        if (!$rsa -or [Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo()) -cne $PinnedPublicKey) { throw "Installer signer does not match update pin" }
        $outer = Get-Content -LiteralPath $Manifest -Raw | ConvertFrom-Json
        $payload = [Convert]::FromBase64String($outer.payload)
        $signature = [Convert]::FromBase64String($outer.signature)
        if (!$rsa.VerifyData($payload,$signature,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)) { throw "Invalid manifest signature" }
        $meta = [Text.Encoding]::UTF8.GetString($payload) | ConvertFrom-Json
        if ($meta.format -ne 1 -or $meta.version -cne $Version -or
            $meta.bytes -ne (Get-Item -LiteralPath $Installer).Length -or
            $meta.sha256 -ine (Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash) { throw "Manifest does not describe this exact installer" }
    } finally { if ($rsa) { $rsa.Dispose() } }
}
