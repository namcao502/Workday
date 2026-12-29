<#
CI only: installs the built NSIS setup into a temp dir, starts the bundled server from it, waits for /api/health,
then uninstalls and checks the server folder is gone. Throws on any failure.
Never run it on a dev machine with Workmate installed: the setup has the same identifier (com.workmate.desktop), so it
would replace that install. Windows PowerShell 5.1 compatible.
#>
param(
    [Parameter(Mandatory = $true)][string]$Setup
)

$ErrorActionPreference = 'Stop'

$Setup = (Resolve-Path $Setup).Path
$work = Join-Path ([IO.Path]::GetTempPath()) ('workmate-bundle-check-' + [Guid]::NewGuid().ToString('N'))
$installDir = Join-Path $work 'install'
$dataDir = Join-Path $work 'data'
New-Item -ItemType Directory -Force $work, $dataDir | Out-Null

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()

$server = $null
try {
    # NSIS reads /D as the rest of the command line, so it must come last and stay unquoted.
    $install = Start-Process -FilePath $Setup -ArgumentList '/S', "/D=$installDir" -Wait -PassThru
    if ($install.ExitCode -ne 0) {
        throw "The installer failed with exit code $($install.ExitCode)."
    }

    $nodeExe = Join-Path $installDir 'server\node.exe'
    $appDir = Join-Path $installDir 'server\app'
    $mainJs = Join-Path $appDir 'packages\server\dist\main.js'
    foreach ($path in @($nodeExe, $mainJs)) {
        if (-not (Test-Path $path)) {
            throw "The installed bundle lacks $path."
        }
    }

    Set-Content -Path (Join-Path $dataDir 'config.json') -Value "{`"port`":$port}" -Encoding ASCII
    $env:WORKMATE_DATA_DIR = $dataDir
    $env:WORKMATE_PORT = "$port"
    $server = Start-Process -FilePath $nodeExe -ArgumentList "`"$mainJs`"" -WorkingDirectory $appDir -WindowStyle Hidden -PassThru

    $healthy = $false
    $deadline = (Get-Date).AddSeconds(30)
    while (-not $healthy -and (Get-Date) -lt $deadline) {
        if ($server.HasExited) {
            throw "The bundled server exited early with code $($server.ExitCode)."
        }
        try {
            $response = Invoke-WebRequest -Uri "http://127.0.0.1:$port/api/health" -UseBasicParsing -TimeoutSec 3
            $healthy = $response.StatusCode -eq 200
        }
        catch {
            Start-Sleep -Milliseconds 500
        }
    }
    if (-not $healthy) {
        throw "The bundled server did not answer /api/health on port $port within 30 s."
    }
    Write-Host "The bundled server answered /api/health on port $port."
}
finally {
    if ($server -and -not $server.HasExited) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        Wait-Process -Id $server.Id -Timeout 15 -ErrorAction SilentlyContinue
    }
}

# The uninstaller exits early (NSIS re-launches a copy of itself), so wait for the folder to go.
$uninstaller = Join-Path $installDir 'uninstall.exe'
if (-not (Test-Path $uninstaller)) {
    throw "The installed bundle lacks $uninstaller."
}
Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait
$serverDir = Join-Path $installDir 'server'
$deadline = (Get-Date).AddSeconds(30)
while ((Test-Path $serverDir) -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
}
if (Test-Path $serverDir) {
    throw "$serverDir is still there after the uninstaller ran."
}
Write-Host 'The uninstaller removed the server folder.'
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
