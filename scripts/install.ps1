# Open Artifact for Windows x64. Run from a normal PowerShell session.
& {
    $ErrorActionPreference = 'Stop'
    if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or
        [Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE','Machine') -ne 'AMD64') {
        throw 'This installer requires 64-bit Windows on an x64 PC.'
    }
    $base = Join-Path $env:LOCALAPPDATA 'Open Artifact'
    $config = Join-Path $base 'config.json'
    $current = Join-Path $base 'current.txt'
    $temp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString())
    $tag = $env:OPEN_ARTIFACT_VERSION
    if (!$tag -or $tag -eq 'latest') { $release = 'latest/download' }
    elseif ($tag -match '^v\d+\.\d+\.\d+$') { $release = "download/$tag" }
    else { throw 'Invalid OPEN_ARTIFACT_VERSION' }
    $url = "https://github.com/dusanstanojeviccs/open-artifact/releases/$release"
    $name = 'open-artifact-x86_64-pc-windows-msvc'
    $archive = "$name.tar.gz"
    New-Item -ItemType Directory -Force $temp,$base | Out-Null
    $utf8 = New-Object Text.UTF8Encoding($false)
    try {
        $file = Join-Path $temp $archive
        if ($env:OPEN_ARTIFACT_RELEASE_DIR) {
            Copy-Item (Join-Path $env:OPEN_ARTIFACT_RELEASE_DIR $archive) $file
            $checks = Get-Content -Raw (Join-Path $env:OPEN_ARTIFACT_RELEASE_DIR 'checksums.txt')
        } else {
            Invoke-WebRequest -UseBasicParsing "$url/$archive" -OutFile $file
            $digestFile = Join-Path $temp "checksums.txt"
            Invoke-WebRequest -UseBasicParsing "$url/checksums.txt" -OutFile $digestFile
            $checks = Get-Content -Raw -LiteralPath $digestFile
        }
        $entry = [regex]::Matches($checks, "(?m)^([a-fA-F0-9]{64})\s+\*?$([regex]::Escape($archive))\r?$")
        if ($entry.Count -ne 1 -or (Get-FileHash $file -Algorithm SHA256).Hash -ne $entry[0].Groups[1].Value) {
            throw 'Release checksum mismatch.'
        }
        $members = & tar.exe -tzf $file
        if ($LASTEXITCODE -ne 0 -or ($members | Where-Object { !$_.StartsWith("$name/") -or $_ -match '(^|/)\.\.(/|$)|[:\\]' })) {
            throw 'Invalid release archive.'
        }
        $types = & tar.exe -tvzf $file
        if ($LASTEXITCODE -ne 0 -or ($types | Where-Object { $_ -notmatch '^[-d]' })) { throw 'Unsupported archive member.' }
        & tar.exe -xzf $file -C $temp
        if ($LASTEXITCODE -ne 0) { throw 'Extraction failed.' }
        $runtime = Join-Path $base ("versions\" + [Guid]::NewGuid().ToString())
        New-Item -ItemType Directory -Force (Split-Path $runtime) | Out-Null
        Move-Item (Join-Path $temp $name) $runtime
        if (!(Test-Path $config)) {
            $username = $env:ARTIFACT_USERNAME
            if (!$username) { $username = Read-Host 'Admin username [admin]'; if (!$username) { $username = 'admin' } }
            $password = $env:ARTIFACT_PASSWORD
            if (!$password) {
                $secret = Read-Host 'Admin password (minimum 6 characters)' -AsSecureString
                $password = [Net.NetworkCredential]::new('', $secret).Password
                $confirm = Read-Host 'Confirm password' -AsSecureString
                if ($password -cne [Net.NetworkCredential]::new('', $confirm).Password) { throw 'Passwords differ.' }
            }
            $settings = @{username=$username; password=$password; data_dir=(Join-Path $base 'data'); public_url='http://localhost:3000'; allow_outside_requests=$false}
            $candidate = Join-Path $temp 'config.json'
            [IO.File]::WriteAllText($candidate, ($settings | ConvertTo-Json), $utf8)
        } else { $candidate = $config }
        $exe = Join-Path $runtime 'bin\open-artifact.exe'
        & $exe --config $candidate --app-dir $runtime --check-config
        if ($LASTEXITCODE -ne 0) { throw 'Configuration validation failed.' }
        if ($candidate -ne $config) { [IO.File]::Move($candidate, $config) }
        $settings = Get-Content -Raw -LiteralPath $config | ConvertFrom-Json
        $port = if ($env:PORT) { $env:PORT } elseif ($settings.port) { $settings.port } else { 3000 }
        $origin = "http://localhost:$port"
        $bindHost = if ($env:HOST) { $env:HOST } elseif ($settings.host) { $settings.host } else { '127.0.0.1' }
        if ($bindHost -eq '0.0.0.0') { $bindHost = '127.0.0.1' }
        if ($bindHost -eq '::') { $bindHost = '::1' }
        $healthUrl = [UriBuilder]::new('http', $bindHost, [int]$port, '/healthz').Uri
        $old = if (Test-Path $current) { [IO.File]::ReadAllText($current) }
        $previous = if ($old) { Join-Path $old 'bin\open-artifact.exe' }
        $argsLine = "--config `"$config`" --app-dir `"$runtime`""
        if ($previous) {
            Get-Process -Name open-artifact -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $previous } | Stop-Process
        }
        $server = Start-Process $exe -ArgumentList $argsLine -WindowStyle Hidden -PassThru
        try {
            $ready = $false
            for ($n=0; $n -lt 50; $n++) {
                Start-Sleep -Milliseconds 200
                if ($server.HasExited) { throw 'The server exited. Check that the configured port is available.' }
                try { $ready = (Invoke-RestMethod $healthUrl -TimeoutSec 3).status -eq 'ok' } catch { $healthError = $_.Exception.Message }
                if ($ready) { break }
            }
            if (!$ready) { throw "Server health check timed out at $healthUrl. $healthError" }
            $shortcutPath = Join-Path ([Environment]::GetFolderPath('Startup')) 'Open Artifact.lnk'
            $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
            $link.TargetPath = $exe; $link.Arguments = $argsLine; $link.WorkingDirectory = $runtime; $link.WindowStyle = 7; $link.Save()
            [IO.File]::WriteAllText($current,$runtime,$utf8)
        } catch {
            if (!$server.HasExited) { $server.Kill() }
            if ($previous) { Start-Process $previous -ArgumentList "--config `"$config`" --app-dir `"$old`"" -WindowStyle Hidden }
            throw
        }
        Write-Host "Open Artifact is running at $origin. Your configuration and data are in $base."
    } finally { Remove-Item -Recurse -Force -LiteralPath $temp }
}
