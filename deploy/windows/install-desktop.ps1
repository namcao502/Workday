<#
Builds the Tauri desktop shell and installs it with its NSIS installer, per user, to %LOCALAPPDATA%\Workmate (listed in
Settings > Apps). Uninstalls the app of the old name (%LOCALAPPDATA%\Workday) once the new one is installed. With -Remove it
runs the uninstaller and removes the Run key value.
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

$tauriDir = Join-Path $env:LOCALAPPDATA 'Workmate'
$tauriExe = Join-Path $tauriDir 'Workmate.exe'
$oldDir = Join-Path $env:LOCALAPPDATA 'Workday'
$oldExe = Join-Path $oldDir 'Workday.exe'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Workmate.lnk'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

# The app was called Workday until 2026-12, a separate install: its data folder is not touched here.
function Remove-WorkdayInstall {
    $running = @(Get-Process -Name 'Workday' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $oldExe })
    $running | Stop-Process -Force
    $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
    $uninstaller = Join-Path $oldDir 'uninstall.exe'
    if (Test-Path $uninstaller) {
        Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
        Write-Host "Ran $uninstaller."
    }
    if (Get-ItemProperty -Path $runKey -Name 'Workday' -ErrorAction SilentlyContinue) {
        Remove-ItemProperty -Path $runKey -Name 'Workday'
        Write-Host "Removed the Run key value 'Workday'."
    }
}

if ($Remove) {
    Get-Process -Name 'Workmate' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $tauriExe } | Stop-Process -Force
    $uninstaller = Join-Path $tauriDir 'uninstall.exe'
    if (Test-Path $uninstaller) {
        Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
        Write-Host "Ran $uninstaller."
    }
    if (Get-ItemProperty -Path $runKey -Name 'Workmate' -ErrorAction SilentlyContinue) {
        Remove-ItemProperty -Path $runKey -Name 'Workmate'
        Write-Host "Removed the Run key value 'Workmate'."
    }
    Remove-WorkdayInstall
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
$builtExe = Join-Path $RepoDir 'desktop\tauri\target\release\Workmate.exe'
$expectedVersion = (Get-Content (Join-Path $RepoDir 'package.json') -Raw | ConvertFrom-Json).version
$versionInfo = (Get-Item $builtExe).VersionInfo
if ($versionInfo.ProductName -ne 'Workmate' -or $versionInfo.FileDescription -ne 'Workmate' -or
    $versionInfo.ProductVersion -ne $expectedVersion) {
    Stop-WithInstalledApp ("$builtExe has no Workmate version resource: '$($versionInfo.ProductName)' " +
        "'$($versionInfo.FileDescription)' '$($versionInfo.ProductVersion)', expected version $expectedVersion.")
}

$bundleDir = Join-Path $RepoDir 'desktop\tauri\target\release\bundle\nsis'
$setup = Get-ChildItem -Path $bundleDir -Filter 'Workmate_*_x64-setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setup) {
    throw "No Workmate_*_x64-setup.exe found in $bundleDir."
}
$runningApp = @(Get-Process -Name 'Workmate' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $tauriExe })
$runningApp | Stop-Process -Force
$runningApp | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
$install = Start-Process -FilePath $setup.FullName -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode -ne 0) {
    throw "The installer $($setup.Name) failed with exit code $($install.ExitCode)."
}
Write-Host "Installed $($setup.Name) to $tauriDir."
# Starting with Windows was chosen for the old app: the new one takes it over.
if (Get-ItemProperty -Path $runKey -Name 'Workday' -ErrorAction SilentlyContinue) {
    Set-ItemProperty -Path $runKey -Name 'Workmate' -Value "`"$tauriExe`" --minimized"
}
Remove-WorkdayInstall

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
$dataDir = if ($env:WORKMATE_DATA_DIR) { $env:WORKMATE_DATA_DIR } else { Join-Path $env:APPDATA 'Workmate' }
$oldDataDir = Join-Path $env:APPDATA 'Workday'
if (-not (Test-Path $dataDir) -and (Test-Path $oldDataDir)) {
    $dataDir = $oldDataDir # as the app itself does, until the folder is renamed
}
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
