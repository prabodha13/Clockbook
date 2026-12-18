$ErrorActionPreference = "Stop"
$version = "1.1.$env:GITHUB_RUN_NUMBER"
if ($version -notmatch '^1\.1\.\d+$') { throw "Invalid release version" }
$signed = $env:PUBLISH_SIGNED -eq "1"
. "$PSScriptRoot/internal-signing-trust.ps1"
$pfx = $null; $cert = $null; $rsa = $null
try {
    $publishArgs = @("publish","desktop/ClockBookQuickSwitch/ClockBookQuickSwitch.csproj","-c","Release","-r","win-x64","--self-contained","true","-o","desktop/publish","-p:Version=$version")
    if ($signed) {
        if (!$env:SIGNING_PFX -or !$env:SIGNING_PASSWORD -or !$env:UPDATE_PUBLIC_KEY) { throw "Signed release credentials not configured" }
        $pfx = Join-Path $env:RUNNER_TEMP ("clockbook-" + [guid]::NewGuid() + ".pfx")
        [IO.File]::WriteAllBytes($pfx,[Convert]::FromBase64String($env:SIGNING_PFX))
        $cert = Import-PfxCertificate -FilePath $pfx -CertStoreLocation Cert:\CurrentUser\My -Password (ConvertTo-SecureString $env:SIGNING_PASSWORD -AsPlainText -Force)
        Remove-Item $pfx -Force; $pfx=$null
        if (@($cert).Count -ne 1 -or !$cert.HasPrivateKey) { throw "A single usable signing certificate is required" }
        $rsa = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
        if (!$rsa -or $rsa.KeySize -lt 2048 -or [Convert]::ToBase64String($rsa.ExportSubjectPublicKeyInfo()) -cne $env:UPDATE_PUBLIC_KEY) { throw "Signing key does not match approved update key" }
        if ($env:INTERNAL_SIGNING -eq "1") {
            if ([Convert]::ToBase64String($cert.RawData) -cne $env:INTERNAL_CERT_BASE64) { throw "PFX does not match approved internal public certificate" }
            $internalCert = Initialize-ClockBookInternalTrust $env:INTERNAL_CERT_BASE64 $env:UPDATE_PUBLIC_KEY
            $internalCert.Dispose()
        }
        $publishArgs += "-p:ClockBookUpdatePublicKey=$env:UPDATE_PUBLIC_KEY"
        $signTool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Filter signtool.exe -Recurse | Where-Object { $_.Directory.Name -eq 'x64' } | Sort-Object FullName -Descending | Select-Object -First 1
        if (!$signTool) { throw "Windows signing tool unavailable" }
    }
    function Sign-ClockBookFile($path) {
        & $signTool.FullName sign /sha1 $cert.Thumbprint /s My /fd SHA256 /tr https://timestamp.digicert.com /td SHA256 $path
        if ($LASTEXITCODE -ne 0) { throw "Signing failed" }
        & $signTool.FullName verify /pa /all $path
        if ($LASTEXITCODE -ne 0) { throw "Signature verification failed" }
    }
    & dotnet @publishArgs
    if ($LASTEXITCODE -ne 0) { throw "Desktop build failed" }
    if ($signed) { Sign-ClockBookFile "desktop/publish/ClockBookQuickSwitch.exe" }
    $compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
    if (!(Test-Path $compiler)) {
        choco install innosetup --yes --no-progress
        if ($LASTEXITCODE -ne 0) { throw "Inno Setup installation failed" }
    }
    & $compiler "/DAppVersion=$version" desktop/installer/ClockBookQuickSwitch.iss
    if ($LASTEXITCODE -ne 0) { throw "Installer build failed" }
    $installer = "desktop/out/ClockBookQuickSwitchSetup.exe"
    if ($signed) { Sign-ClockBookFile $installer }
    $hash = (Get-FileHash $installer -Algorithm SHA256).Hash
    "$hash  ClockBookQuickSwitchSetup.exe" | Set-Content desktop/out/SHA256.txt
    # The small, optional upgrade contains only the companion's own files.
    # Hash every file omitted from it, including the native and managed runtimes.
    # The existing installation must match exactly before Inno copies anything.
    $publishRoot = (Resolve-Path desktop/publish).Path
    $requiredApp = @("ClockBookQuickSwitch.exe", "ClockBookQuickSwitch.dll", "ClockBookQuickSwitch.deps.json", "ClockBookQuickSwitch.runtimeconfig.json")
    foreach ($name in $requiredApp) {
        if (!(Test-Path (Join-Path $publishRoot $name) -PathType Leaf)) { throw "Missing companion payload: $name" }
    }
    foreach ($name in @("coreclr.dll","hostfxr.dll","hostpolicy.dll")) {
        if (!(Test-Path (Join-Path $publishRoot $name) -PathType Leaf)) { throw "Missing self-contained runtime: $name" }
    }
    $manifest = @(
        Get-ChildItem -LiteralPath $publishRoot -Recurse -File -Force | Sort-Object FullName | ForEach-Object {
            $relative = [IO.Path]::GetRelativePath($publishRoot,$_.FullName)
            if ($relative -notlike "ClockBookQuickSwitch.*" -or $relative.Contains([IO.Path]::DirectorySeparatorChar)) {
                if ($relative.Contains("|") -or $relative.Contains("..")) { throw "Invalid runtime path" }
                "{0}|{1}" -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash,$relative
            }
        }
    )
    if ($manifest.Count -lt 3) { throw "Runtime compatibility manifest is incomplete" }
    $manifest | Set-Content desktop/installer/quick-switch-runtime-compatibility.txt -Encoding utf8NoBOM
    & $compiler "/DAppVersion=$version" "/DQuickUpgrade=1" desktop/installer/ClockBookQuickSwitch.iss
    if ($LASTEXITCODE -ne 0) { throw "Fast update build failed" }
    $upgrade = "desktop/out-update/ClockBookQuickSwitchUpdate.exe"
    if ($signed) { Sign-ClockBookFile $upgrade }
    $upgradeHash = (Get-FileHash $upgrade -Algorithm SHA256).Hash
    "$upgradeHash  ClockBookQuickSwitchUpdate.exe" | Set-Content desktop/out-update/SHA256.txt
    $fullSize = (Get-Item $installer).Length
    $upgradeSize = (Get-Item $upgrade).Length
    Write-Host ("Full installer: {0:N2} MiB; fast update: {1:N2} MiB" -f ($fullSize/1MB),($upgradeSize/1MB))
    if ($upgradeSize -ge $fullSize) { throw "Fast update is not smaller than the full installer" }
    if ($signed) {
        $payload = [Text.Encoding]::UTF8.GetBytes((@{format=1;version=$version;sha256=$hash;bytes=(Get-Item $installer).Length} | ConvertTo-Json -Compress))
        $signature = $rsa.SignData($payload,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
        @{payload=[Convert]::ToBase64String($payload);signature=[Convert]::ToBase64String($signature)} | ConvertTo-Json -Compress | Set-Content desktop/out/quick-switch-update.json -Encoding utf8NoBOM
    }
} finally {
    if ($rsa) { $rsa.Dispose() }
    if ($cert) { foreach ($c in @($cert)) { Remove-Item "Cert:\CurrentUser\My\$($c.Thumbprint)" -Force -ErrorAction SilentlyContinue } }
    if ($pfx) { Remove-Item $pfx -Force -ErrorAction SilentlyContinue }
}
