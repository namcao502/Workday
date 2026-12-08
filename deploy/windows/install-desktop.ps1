<#
Builds the Tauri desktop shell and installs it with its NSIS installer, per user, to %LOCALAPPDATA%\Workday (listed in
Settings > Apps). Retires the old .NET shell (%LOCALAPPDATA%\Programs\Workday and its Start Menu shortcut) first. With
-Remove it runs the uninstaller, removes the Run key value and the old .NET install.
By default it builds the shell alone (npm run desktop:build:shell, about a minute): installed from a clone, the app
runs this clone's server (serverDir), so the bundled server would be minutes of packing for nothing. -Bundled builds
the full release installer with the bundled server (npm run desktop:build).
Windows PowerShell 5.1 compatible.
The tray's "Update desktop app" runs it with -WaitPid (the exiting app), -Relaunch and -LogPath.
#>
param(
    [string]$RepoDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
    [switch]$Remove,
    [switch]$Bundled,
    [int]$WaitPid = 0,
    [switch]$Relaunch,
    [string]$LogPath = ''
)

$ErrorActionPreference = 'Stop'
if ($LogPath) {
    Start-Transcript -Path $LogPath -Force | Out-Null
}
if ($WaitPid -gt 0) {
    # The running exe locks its files, so build and install only after it has exited.
    Wait-Process -Id $WaitPid -Timeout 60 -ErrorAction SilentlyContinue
}

$tauriDir = Join-Path $env:LOCALAPPDATA 'Workday'
$tauriExe = Join-Path $tauriDir 'Workday.exe'
$oldDir = Join-Path $env:LOCALAPPDATA 'Programs\Workday'
$oldExe = Join-Path $oldDir 'WorkdayDesktop.exe'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Workday.lnk'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Remove-OldDotnetInstall {
    $running = @(Get-Process -Name 'WorkdayDesktop' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $oldExe })
    $running | Stop-Process -Force
    # A killed process still holds its DLLs for a moment; deleting them before it is gone fails.
    $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    if (Test-Path $oldDir) {
        Remove-Item $oldDir -Recurse -Force
        Write-Host "Removed $oldDir."
    }
    # Only the old shortcut: the NSIS installer creates one with the same name.
    if (Test-Path $shortcut) {
        $shell = New-Object -ComObject WScript.Shell
        if ($shell.CreateShortcut($shortcut).TargetPath -eq $oldExe) {
            Remove-Item $shortcut -Force
            Write-Host "Removed $shortcut."
        }
    }
}

if ($Remove) {
    Get-Process -Name 'Workday' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $tauriExe } | Stop-Process -Force
    $uninstaller = Join-Path $tauriDir 'uninstall.exe'
    if (Test-Path $uninstaller) {
        Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
        Write-Host "Ran $uninstaller."
    }
    if (Get-ItemProperty -Path $runKey -Name 'Workday' -ErrorAction SilentlyContinue) {
        Remove-ItemProperty -Path $runKey -Name 'Workday'
        Write-Host "Removed the Run key value 'Workday'."
    }
    Remove-OldDotnetInstall
    return
}

# The Tauri CLI calls cargo, which the launching shell's PATH may lack.
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (($env:Path -split ';') -notcontains $cargoBin) {
    $env:Path = "$cargoBin;$env:Path"
}

Push-Location $RepoDir
try {
    $buildScript = if ($Bundled) { 'desktop:build' } else { 'desktop:build:shell' }
    npm run $buildScript
    $buildExit = $LASTEXITCODE
}
finally {
    Pop-Location
}
# A failed build still reopens the installed app, so the tray never just disappears.
function Stop-WithInstalledApp([string]$message) {
    if ($Relaunch) {
        if (Test-Path $tauriExe) {
            Start-Process -FilePath $tauriExe
        }
        elseif (Test-Path $oldExe) {
            Start-Process -FilePath $oldExe
        }
    }
    throw $message
}

if ($buildExit -ne 0) {
    Stop-WithInstalledApp "npm run $buildScript failed with exit code $buildExit."
}

# Notifications, Task Manager and Properties show the exe's version resource; without it they show the file name.
$builtExe = Join-Path $RepoDir 'desktop\tauri\target\release\Workday.exe'
$expectedVersion = (Get-Content (Join-Path $RepoDir 'package.json') -Raw | ConvertFrom-Json).version
$versionInfo = (Get-Item $builtExe).VersionInfo
if ($versionInfo.ProductName -ne 'Workday' -or $versionInfo.FileDescription -ne 'Workday' -or
    $versionInfo.ProductVersion -ne $expectedVersion) {
    Stop-WithInstalledApp ("$builtExe has no Workday version resource: '$($versionInfo.ProductName)' " +
        "'$($versionInfo.FileDescription)' '$($versionInfo.ProductVersion)', expected version $expectedVersion.")
}

Remove-OldDotnetInstall

$bundleDir = Join-Path $RepoDir 'desktop\tauri\target\release\bundle\nsis'
$setup = Get-ChildItem -Path $bundleDir -Filter 'Workday_*_x64-setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setup) {
    throw "No Workday_*_x64-setup.exe found in $bundleDir."
}
$runningApp = @(Get-Process -Name 'Workday' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $tauriExe })
$runningApp | Stop-Process -Force
$runningApp | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
$install = Start-Process -FilePath $setup.FullName -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) {
    throw "The installer $($setup.Name) failed with exit code $($install.ExitCode)."
}
Write-Host "Installed $($setup.Name) to $tauriDir."

# NSIS leaves the shortcut's icon unset; name the exe's icon so a cached default icon cannot stick to it.
if (Test-Path $shortcut) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($shortcut)
    if ($link.TargetPath -eq $tauriExe) {
        $link.IconLocation = "$tauriExe,0"
        $link.Save()
    }
}
# Windows keeps the old icon in its cache; this refreshes it without waiting.
Start-Process -WindowStyle Hidden "$env:SystemRoot\System32\ie4uinit.exe" -ArgumentList '-show' -ErrorAction SilentlyContinue

# The installed exe sits outside the repo, so it cannot find the server by walking up: record the repo once.
$dataDir = if ($env:WORKDAY_DATA_DIR) { $env:WORKDAY_DATA_DIR } else { Join-Path $env:APPDATA 'Workday' }
$settingsPath = Join-Path $dataDir 'desktop.json'
$settings = if (Test-Path $settingsPath) { Get-Content $settingsPath -Raw | ConvertFrom-Json } else { New-Object PSObject }
if (-not $settings.serverDir) {
    $settings | Add-Member -NotePropertyName 'serverDir' -NotePropertyValue $RepoDir -Force
    New-Item -ItemType Directory -Force $dataDir | Out-Null
    $settings | ConvertTo-Json -Depth 5 | Set-Content -Path $settingsPath -Encoding UTF8
    Write-Host "Set serverDir to $RepoDir in $settingsPath."
}

if ($Relaunch) {
    Start-Process -FilePath $tauriExe
}
