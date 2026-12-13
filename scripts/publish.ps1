param(
    [string]$Configuration = "Release",
    [string]$Runtime = "win-x64",
    [string]$Output = "dist/VkMusicDesktop",
    [switch]$SkipDesktopShortcut
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$outputPath = Join-Path $root $Output

$dotnet = (Get-Command dotnet -ErrorAction SilentlyContinue).Source
if (-not $dotnet) { $dotnet = "C:\Program Files\dotnet\dotnet.exe" }
if (-not (Test-Path $dotnet)) { throw "dotnet not found. Install .NET 10 SDK." }

Write-Host "== VK Music Desktop: publish ==" -ForegroundColor Cyan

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

Write-Host "Publishing self-contained WPF app..." -ForegroundColor DarkGray
$dataBackup = Join-Path $root ".publish-data"
if (Test-Path $outputPath) {
    if (Test-Path (Join-Path $outputPath "data")) {
        if (Test-Path $dataBackup) { Remove-Item $dataBackup -Recurse -Force }
        Move-Item (Join-Path $outputPath "data") $dataBackup
    }
    Remove-Item $outputPath -Recurse -Force
}
& $dotnet publish (Join-Path $root "src/VkMusic.Desktop/VkMusic.Desktop.csproj") `
    -c $Configuration `
    -r $Runtime `
    --self-contained true `
    -p:PublishSingleFile=false `
    -p:DebugType=None `
    -p:DebugSymbols=false `
    -o $outputPath
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }

if (Test-Path $dataBackup) {
    New-Item $outputPath -ItemType Directory -Force | Out-Null
    Move-Item $dataBackup (Join-Path $outputPath "data")
}

Copy-Item (Join-Path $root "run.bat") (Join-Path $outputPath "run.bat") -Force
Copy-Item (Join-Path $root "README.md") (Join-Path $outputPath "README.md") -Force

$exePath = Join-Path $outputPath "VkMusicDesktop.exe"
if (-not $SkipDesktopShortcut -and (Test-Path $exePath)) {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $oldShortcut = Join-Path $desktop "VK Music Desktop.lnk"
    if (Test-Path $oldShortcut) { Remove-Item $oldShortcut -Force -ErrorAction SilentlyContinue }
    $shortcutPath = Join-Path $desktop "luxxima.lnk"
    $wsh = New-Object -ComObject WScript.Shell
    $shortcut = $wsh.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $exePath
    $shortcut.WorkingDirectory = $outputPath
    $shortcut.IconLocation = "$exePath,0"
    $shortcut.Description = "luxxima"
    $shortcut.Save()
    Write-Host "Desktop shortcut created: $shortcutPath" -ForegroundColor Green
}

$size = [math]::Round(((Get-ChildItem $outputPath -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host ""
Write-Host "Done: $outputPath ($size MB)" -ForegroundColor Green
Write-Host "Run: $exePath" -ForegroundColor Green
