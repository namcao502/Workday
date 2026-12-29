# Workmate installer. Run in PowerShell:
#   irm https://github.com/namcao502/Workmate/releases/latest/download/install.ps1 | iex
# Downloads the latest release's setup, checks it against the SHA-256 digest GitHub reports, installs it per user
# (no admin) into %LOCALAPPDATA%\Workmate and starts it. Updating is the same command.
# To also clone the source and run the server from it (needs git and Node 22, installed with winget if missing):
#   & ([scriptblock]::Create((irm https://github.com/namcao502/Workmate/releases/latest/download/install.ps1))) -Source "$HOME\Workmate"
# Running that again pulls and rebuilds the source.
# ASCII only: text piped through "irm | iex" may be decoded with the wrong code page.
# Errors are thrown, never "exit": exit would close the terminal the user pasted this into.
param([string]$Source = '')

& {
    param([string]$Source)
    $ErrorActionPreference = 'Stop'
    # Windows PowerShell 5 downloads very slowly while drawing a progress bar.
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $api = 'https://api.github.com/repos/namcao502/Workmate/releases/latest'
    $downloadPrefix = 'https://github.com/namcao502/Workmate/releases/download/'
    $cloneUrl = 'https://github.com/namcao502/Workmate.git'
    $installDir = Join-Path $env:LOCALAPPDATA 'Workmate'
    $exe = Join-Path $installDir 'Workmate.exe'
    $shortcutPath = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Workmate.lnk'
    $dataDir = if ($env:WORKMATE_DATA_DIR) { $env:WORKMATE_DATA_DIR } else { Join-Path $env:APPDATA 'Workmate' }

    function Update-PathFromRegistry {
        $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
        $user = [Environment]::GetEnvironmentVariable('Path', 'User')
        $env:Path = "$machine;$user"
    }

    function Assert-Tool([string]$command, [string]$wingetId) {
        if (Get-Command $command -ErrorAction SilentlyContinue) {
            return
        }
        if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
            throw "$command is not installed and winget is missing; install $wingetId yourself and run this again."
        }
        Write-Host "Installing $wingetId with winget..."
        winget install --id $wingetId --exact --source winget --accept-package-agreements --accept-source-agreements
        Update-PathFromRegistry
        if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
            throw "$wingetId was installed but $command is still not on PATH; open a new terminal and run this again."
        }
    }

    function Invoke-Native([string]$what, [scriptblock]$command) {
        & $command
        if ($LASTEXITCODE -ne 0) {
            throw "$what failed with exit code $LASTEXITCODE."
        }
    }

    # Clones (or pulls) the source and builds it; the app then runs the server from there.
    function Install-Source([string]$dir) {
        Assert-Tool 'git' 'Git.Git'
        Assert-Tool 'node' 'OpenJS.NodeJS.LTS'
        $major = [int]((node --version).TrimStart('v').Split('.')[0])
        if ($major -lt 22) {
            throw "Workmate needs Node 22 or newer; found $(node --version). Update Node and run this again."
        }
        if (Test-Path (Join-Path $dir '.git')) {
            Write-Host "Pulling $dir..."
            Invoke-Native 'git pull' { git -C $dir pull --ff-only }
        }
        elseif ((Test-Path $dir) -and @(Get-ChildItem -Force $dir).Count -ne 0) {
            throw "$dir exists and is not a git clone; pick an empty or new folder."
        }
        else {
            Write-Host "Cloning $cloneUrl to $dir..."
            Invoke-Native 'git clone' { git clone $cloneUrl $dir }
        }
        Push-Location $dir
        try {
            Write-Host 'Installing packages (npm ci)...'
            Invoke-Native 'npm ci' { npm.cmd ci }
            Write-Host 'Building (npm run build)...'
            Invoke-Native 'npm run build' { npm.cmd run build }
        }
        finally {
            Pop-Location
        }
    }

    # The shell reads serverDir from desktop.json at start; other keys there are kept.
    function Set-ServerDir([string]$dir) {
        $path = Join-Path $dataDir 'desktop.json'
        $settings = if (Test-Path $path) { Get-Content $path -Raw | ConvertFrom-Json } else { New-Object PSObject }
        $settings | Add-Member -NotePropertyName 'serverDir' -NotePropertyValue $dir -Force
        New-Item -ItemType Directory -Force $dataDir | Out-Null
        [IO.File]::WriteAllText($path, ($settings | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
        Write-Host "Set serverDir to $dir in $path."
    }

    Write-Host 'Looking up the latest Workmate release...'
    $release = Invoke-RestMethod -Uri $api -Headers @{ 'User-Agent' = 'workmate-install'; 'Accept' = 'application/vnd.github+json' }
    $asset = @($release.assets | Where-Object { $_.name -match '^Workmate_.+_x64-setup\.exe$' }) | Select-Object -First 1
    if (-not $asset) {
        throw "The latest release $($release.tag_name) has no Workmate_<version>_x64-setup.exe asset."
    }
    if (-not $asset.digest -or $asset.digest -notmatch '^sha256:([0-9a-fA-F]{64})$') {
        throw "GitHub reports no SHA-256 digest for $($asset.name); refusing to install it."
    }
    $expected = $Matches[1]
    if (-not $asset.browser_download_url.StartsWith($downloadPrefix)) {
        throw "Unexpected download URL $($asset.browser_download_url); refusing to install it."
    }

    $temp = Join-Path ([IO.Path]::GetTempPath()) ('workmate-install-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force $temp | Out-Null
    try {
        $setup = Join-Path $temp $asset.name
        Write-Host "Downloading $($asset.name)..."
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $setup -UseBasicParsing
        $actual = (Get-FileHash $setup -Algorithm SHA256).Hash
        if ($actual -ne $expected) {
            throw "Checksum mismatch for $($asset.name) (expected $expected, got $actual). Nothing was installed."
        }

        # The running app and its bundled server lock their files.
        $running = @(Get-Process -Name 'Workmate', 'node' -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -and $_.Path.StartsWith("$installDir\", [StringComparison]::OrdinalIgnoreCase) })
        if ($running.Count -ne 0) {
            Write-Host 'Stopping the running Workmate...'
            $running | Stop-Process -Force -ErrorAction SilentlyContinue
            $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
        }

        Write-Host 'Installing...'
        $install = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
        if ($install.ExitCode -ne 0) {
            throw "The installer failed with exit code $($install.ExitCode)."
        }
        if (-not (Test-Path $exe)) {
            throw "The installer finished but $exe is missing."
        }

        # NSIS leaves the shortcut's icon unset; name the exe's icon so a cached default icon cannot stick to it.
        if (Test-Path $shortcutPath) {
            $shell = New-Object -ComObject WScript.Shell
            $link = $shell.CreateShortcut($shortcutPath)
            if ($link.TargetPath -eq $exe) {
                $link.IconLocation = "$exe,0"
                $link.Save()
            }
        }
        # Windows keeps the old icon in its cache; this refreshes it without waiting.
        Start-Process -WindowStyle Hidden "$env:SystemRoot\System32\ie4uinit.exe" -ArgumentList '-show' -ErrorAction SilentlyContinue

        # Before the app starts: it picks the server source once, at start.
        if ($Source) {
            $sourceDir = [IO.Path]::GetFullPath($Source)
            Install-Source $sourceDir
            Set-ServerDir $sourceDir
        }

        Start-Process -FilePath $exe
        Write-Host "Workmate $($release.tag_name) installed to $installDir and started. Look for it in the tray."
    }
    finally {
        Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
    }
} $Source
