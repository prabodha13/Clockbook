# Windows CI only: use a fresh isolated per-user installation on the disposable runner.
$ErrorActionPreference = "Stop"
$full = (Resolve-Path "desktop/out/ClockBookQuickSwitchSetup.exe").Path
$fast = (Resolve-Path "desktop/out-update/ClockBookQuickSwitchUpdate.exe").Path
$root = Join-Path $env:RUNNER_TEMP ("clockbook-upgrade-check-" + [guid]::NewGuid().ToString("N"))
$install = Join-Path $root "installed"
New-Item -ItemType Directory -Path $root | Out-Null
function Stop-Companion {
    foreach ($process in @(Get-Process -Name ClockBookQuickSwitch -ErrorAction SilentlyContinue)) {
        if (!$process.HasExited) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            if (!$process.WaitForExit(10000)) { throw "Companion did not exit on the isolated test runner" }
        }
    }
}
function Invoke-Setup([string]$file,[string]$test,[int]$expected) {
    $log = Join-Path $root "$test.log"
    $argsString = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /DIR=`"$install`" /TASKS=`"`" /LOG=`"$log`""
    $process = Start-Process -FilePath $file -ArgumentList $argsString -PassThru
    if (!$process.WaitForExit(120000)) {
        Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
        throw "$test timed out"
    }
    if ($process.ExitCode -ne $expected) {
        if (Test-Path $log) { Get-Content $log -Tail 35 | Write-Host }
        throw "$test returned $($process.ExitCode), expected $expected"
    }
    Write-Host "PASS: $test"
}
try {
    Invoke-Setup $fast "refuse-fast-without-installation" 7
    if (Test-Path (Join-Path $install "ClockBookQuickSwitch.dll")) { throw "Incomplete installation was written" }
    Invoke-Setup $full "full-install" 0
    Stop-Companion

    $app = Join-Path $install "ClockBookQuickSwitch.deps.json"
    $runtime = Join-Path $install "hostfxr.dll"
    $runtimeHash = (Get-FileHash -LiteralPath $runtime).Hash
    # Modify an app-owned file to demonstrate that the compatible fast installer replaces it.
    Add-Content -LiteralPath $app -Value " "
    Invoke-Setup $fast "compatible-fast-update" 0
    Stop-Companion
    $appHash = (Get-FileHash -LiteralPath $app).Hash
    if ($appHash -ne (Get-FileHash desktop/publish/ClockBookQuickSwitch.deps.json).Hash) { throw "Fast update did not install the new app files" }
    if ((Get-FileHash -LiteralPath $runtime).Hash -ne $runtimeHash) { throw "Fast update changed runtime files" }

    # A missing or corrupt omitted file must cause a refusal before copying app files.
    Add-Content -LiteralPath $app -Value " "
    $markerHash = (Get-FileHash -LiteralPath $app).Hash
    $savedRuntime = Join-Path $root "hostfxr-backup.dll"
    Move-Item -LiteralPath $runtime -Destination $savedRuntime
    try {
        Invoke-Setup $fast "refuse-missing-runtime" 7
        if ((Get-FileHash -LiteralPath $app).Hash -ne $markerHash) { throw "Rejected update changed app payload" }
        Copy-Item -LiteralPath $savedRuntime -Destination $runtime
        [IO.File]::AppendAllText($runtime,"corrupt")
        Invoke-Setup $fast "refuse-modified-runtime" 7
        if ((Get-FileHash -LiteralPath $app).Hash -ne $markerHash) { throw "Rejected update changed app payload" }
    } finally {
        if (Test-Path $runtime) { Remove-Item -LiteralPath $runtime -Force }
        Move-Item -LiteralPath $savedRuntime -Destination $runtime
    }
} finally {
    Stop-Companion
    $uninstaller = Get-ChildItem -LiteralPath $install -Filter unins*.exe -File -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($uninstaller) {
        $p = Start-Process -FilePath $uninstaller.FullName -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART" -PassThru
        if (!$p.WaitForExit(60000)) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    }
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
