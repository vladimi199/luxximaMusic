param(
    [string]$Output = "dist/luxxima",
    [switch]$SkipDesktopShortcut
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$outputPath = Join-Path $root $Output

# Stop running instances so files aren't locked
Get-Process luxxima, VkMusicDesktop -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

# Ensure Rust GNU toolchain + WinLibs GCC are on PATH
$tc = Join-Path $env:USERPROFILE ".rustup\toolchains\stable-x86_64-pc-windows-gnu\bin"
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$env:PATH = "$tc;$cargoBin;" + [System.Environment]::GetEnvironmentVariable("Path", "User") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "Machine")
if (Test-Path (Join-Path $tc "rustc.exe")) {
    $env:RUSTC = Join-Path $tc "rustc.exe"
}
$targetDir = Join-Path $env:LOCALAPPDATA "luxxima-cargo-target"
$env:CARGO_TARGET_DIR = $targetDir

Write-Host "== luxxima (Rust): publish ==" -ForegroundColor Cyan

# 1. Build React frontend -> wwwroot/
Push-Location (Join-Path $root "web")
try {
    if (-not (Test-Path "node_modules")) {
        Write-Host "npm install..." -ForegroundColor DarkGray
        npm install
        if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
    }
    Write-Host "Building React frontend..." -ForegroundColor DarkGray
    $viteTmp = Join-Path (Get-Location) ".vite-tmp"
    New-Item -ItemType Directory -Force $viteTmp | Out-Null
    $prevTemp = $env:TEMP; $prevTmp = $env:TMP
    $env:TEMP = $viteTmp; $env:TMP = $viteTmp
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
    }
    finally {
        $env:TEMP = $prevTemp; $env:TMP = $prevTmp
        Remove-Item -Recurse -Force $viteTmp -ErrorAction SilentlyContinue
    }
}
finally {
    Pop-Location
}

# 2. Build Rust release binaries (luxxima.exe + luxxima-server.exe)
Write-Host "Building Rust release binaries..." -ForegroundColor DarkGray
Push-Location $root
try {
    cargo build --release --bin luxxima --bin luxxima-server
    if ($LASTEXITCODE -ne 0) { throw "cargo build --release failed" }
}
finally {
    Pop-Location
}

# 3. Assemble dist/luxxima/
$releaseDir = Join-Path $targetDir "release"
$builtExe = Join-Path $releaseDir "luxxima.exe"
if (-not (Test-Path $builtExe)) { throw "Built luxxima.exe not found at $builtExe" }

if (Test-Path $outputPath) {
    Remove-Item $outputPath -Recurse -Force
}
New-Item -ItemType Directory -Force $outputPath | Out-Null
Copy-Item $builtExe (Join-Path $outputPath "luxxima.exe") -Force
$wv2Dll = Get-ChildItem -Path (Join-Path $env:USERPROFILE ".cargo\registry\src") -Filter "WebView2Loader.dll" -Recurse -ErrorAction SilentlyContinue |
    Where-Object { $_.DirectoryName -match "x64" } |
    Select-Object -First 1 -ExpandProperty FullName
if (-not $wv2Dll) { throw "WebView2Loader.dll (x64) not found in cargo registry" }
Copy-Item $wv2Dll (Join-Path $outputPath "WebView2Loader.dll") -Force
Copy-Item (Join-Path $root "wwwroot") (Join-Path $outputPath "wwwroot") -Recurse -Force
if (Test-Path (Join-Path $root "README.md")) {
    Copy-Item (Join-Path $root "README.md") (Join-Path $outputPath "README.md") -Force
}

# 4. Also install to %LOCALAPPDATA%\luxxima (clean ASCII path outside Desktop)
$installDir = Join-Path $env:LOCALAPPDATA "luxxima"
if (Test-Path $installDir) {
    Remove-Item $installDir -Recurse -Force
}
New-Item -ItemType Directory -Force $installDir | Out-Null
Copy-Item (Join-Path $outputPath "*") $installDir -Recurse -Force

# 5. Create/update Desktop shortcut pointing to %LOCALAPPDATA%\luxxima\luxxima.exe
$exePath = Join-Path $installDir "luxxima.exe"
if (-not $SkipDesktopShortcut -and (Test-Path $exePath)) {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $oldShortcut = Join-Path $desktop "VK Music Desktop.lnk"
    if (Test-Path $oldShortcut) { Remove-Item $oldShortcut -Force -ErrorAction SilentlyContinue }
    $shortcutPath = Join-Path $desktop "luxxima.lnk"
    $wsh = New-Object -ComObject WScript.Shell
    $shortcut = $wsh.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $exePath
    $shortcut.WorkingDirectory = $installDir
    $shortcut.IconLocation = "$exePath,0"
    $shortcut.Description = "luxxima"
    $shortcut.Save()

    # Refresh Explorer shell icon cache
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellNotify {
    [DllImport("shell32.dll")]
    public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue
    try { [ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero) } catch {}

    Write-Host "Desktop shortcut updated: $shortcutPath" -ForegroundColor Green
}

$exeMb = [math]::Round(((Get-Item $exePath).Length / 1MB), 1)
$totalMb = [math]::Round(((Get-ChildItem $outputPath -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host ""
Write-Host "Done: $outputPath (luxxima.exe: $exeMb MB, total: $totalMb MB)" -ForegroundColor Green
Write-Host "Run: $exePath" -ForegroundColor Green
