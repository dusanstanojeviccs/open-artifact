#!/usr/bin/env bash
# Installs a complete release and a persistent user service. No cargo/npm needed.
# curl -fsSL https://install.openartifact.sh/install.sh | bash
# Bash closes the quote on the next line. PowerShell treats the Bash preamble
# as a here-string until the Windows section, then skips Unix code with <# #>.
echo @'
' >/dev/null
set -euo pipefail
umask 077
fail() { printf 'open-artifact: %s\n' "$*" >&2; exit 1; }
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    script="$(mktemp --suffix=.ps1)"
    trap 'rm -f "$script"' EXIT
    # The first line closes the PowerShell here-string. Git Bash needs only
    # the Windows code, which is embedded here even when this file is piped in.
    tail -n +2 > "$script" <<'<#'
'@ > $null
# Open Artifact for Windows x64. Run from a normal PowerShell session.
& {
    $ErrorActionPreference = 'Stop'
    if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or
        [Environment]::GetEnvironmentVariable('PROCESSOR_ARCHITECTURE','Machine') -ne 'AMD64') {
        throw 'This installer requires 64-bit Windows on an x64 PC.'
    }
    # Git Bash puts its own tar.exe first on PATH. Use Windows tar for drive-letter paths.
    $systemDir = if ([Environment]::Is64BitProcess) { 'System32' } else { 'Sysnative' }
    $tar = Join-Path $env:SystemRoot "$systemDir\tar.exe"
    if (!(Test-Path -LiteralPath $tar)) { throw 'Windows tar.exe is required. Install Windows updates and try again.' }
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
        $members = & $tar -tzf $file
        if ($LASTEXITCODE -ne 0 -or ($members | Where-Object { !$_.StartsWith("$name/") -or $_ -match '(^|/)\.\.(/|$)|[:\\]' })) {
            throw 'Invalid release archive.'
        }
        $types = & $tar -tvzf $file
        if ($LASTEXITCODE -ne 0 -or ($types | Where-Object { $_ -notmatch '^[-d]' })) { throw 'Unsupported archive member.' }
        & $tar -xzf $file -C $temp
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
<#
    if [[ -t 2 && ! -t 0 ]]; then exec </dev/tty; fi
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$script")"
    exit $?
    ;;
esac
[[ "$(id -u)" != 0 ]] || fail 'Run as your regular user, without sudo. Use Docker for a root-managed installation.'
for cmd in curl tar uname mktemp; do command -v "$cmd" >/dev/null || fail "$cmd is required"; done
case "$(uname -s)" in Linux) os=unknown-linux-musl;; Darwin) os=apple-darwin;; *) fail 'Supported systems: Linux, macOS, and Windows x64';; esac
case "$(uname -m)" in x86_64|amd64) arch=x86_64;; aarch64|arm64) arch=aarch64;; *) fail 'Supported CPUs: x86_64 and arm64';; esac
target="${arch}-${os}"
version="${OPEN_ARTIFACT_VERSION:-latest}"
[[ "$version" == latest || "$version" =~ ^v[0-9]+\.[0-9]+\.[0-9]+([.-][A-Za-z0-9.-]+)?$ ]] || fail 'Invalid release version'
repo=https://github.com/dusanstanojeviccs/open-artifact
if [[ -n "${OPEN_ARTIFACT_RELEASES_URL:-}" ]]; then
  base="${OPEN_ARTIFACT_RELEASES_URL%/}/${version}"
elif [[ "$version" == latest ]]; then base="${repo}/releases/latest/download"
else base="${repo}/releases/download/${version}"; fi
case "$base" in https://*|file://*) ;; *) fail 'Release downloads require HTTPS (file:// is supported for offline installation)' ;; esac
archive="open-artifact-${target}.tar.gz"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT
fetch() { curl --fail --silent --show-error --location --proto '=https,file' --proto-redir '=https' --retry 3 "$1" -o "$2"; }
printf 'Downloading Open Artifact for %s…\n' "$target"
fetch "$base/$archive" "$staging/$archive"
fetch "$base/checksums.txt" "$staging/checksums.txt"
expected="$(awk -v file="$archive" '$2==file {print $1}' "$staging/checksums.txt")"
[[ "$expected" =~ ^[a-fA-F0-9]{64}$ ]] || fail 'No unique valid checksum for this archive'
if command -v sha256sum >/dev/null; then actual="$(sha256sum "$staging/$archive" | awk '{print $1}')"
elif command -v shasum >/dev/null; then actual="$(shasum -a 256 "$staging/$archive" | awk '{print $1}')"
else fail 'sha256sum or shasum is required'; fi
[[ "$actual" == "$expected" ]] || fail 'Checksum mismatch; nothing was installed'
# Refuse paths outside the expected package before extraction. Our release
# packager dereferences symlinks; archives contain directories and regular files.
tar -tzf "$staging/$archive" > "$staging/members"
awk -v root="open-artifact-$target" 'index($0,root "/")!=1 || $0 ~ /(^|\/)\.\.(\/|$)/ {bad=1} END{exit bad}' "$staging/members" || fail 'Unsafe archive path'
if tar -tvzf "$staging/$archive" | awk 'substr($0,1,1)!="d" && substr($0,1,1)!="-" {bad=1} END {exit !bad}'; then fail 'Archive contains links or special files'; fi
tar -xzf "$staging/$archive" -C "$staging"
runtime="$staging/open-artifact-$target"
[[ -x "$runtime/bin/node" && -x "$runtime/bin/open-artifact" ]] || fail 'Release is missing runtime binaries'
"$runtime/bin/open-artifact" --version
"$runtime/bin/node" "$runtime/scripts/install-runtime.mjs" "$runtime"
#>
