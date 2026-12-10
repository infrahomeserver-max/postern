# Install or update Postern on Windows 10/11 from the latest release (checksum verified, no admin needed).
#   irm https://github.com/infrahomeserver-max/postern/releases/latest/download/install.ps1 | iex
#   & ([scriptblock]::Create((irm https://github.com/infrahomeserver-max/postern/releases/latest/download/install.ps1))) -Tag v0.2.1
param([string]$Tag = "", [switch]$Purge)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Repo = if ($env:POSTERN_REPO) { $env:POSTERN_REPO } else { "infrahomeserver-max/postern" }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
if (-not $Tag) {
  $r = [System.Net.WebRequest]::Create("https://github.com/$Repo/releases/latest"); $r.AllowAutoRedirect = $false
  $loc = $r.GetResponse().Headers["Location"]; $Tag = ($loc -split "/")[-1]
}
if ($Tag -notmatch '^v\d') { throw "No published release found. Check https://github.com/$Repo/releases" }
$Ver = $Tag.TrimStart("v"); $File = "Postern-Setup-$Ver-windows-x64.exe"
$Dir = Join-Path ([IO.Path]::GetTempPath()) ("postern-" + [guid]::NewGuid().ToString("N")); New-Item -ItemType Directory -Path $Dir | Out-Null
try {
  $Url = "https://github.com/$Repo/releases/download/$Tag"
  Write-Host "==> Downloading Postern $Tag"
  Invoke-WebRequest "$Url/SHA256SUMS" -OutFile "$Dir\SHA256SUMS" -UseBasicParsing
  Invoke-WebRequest "$Url/$File" -OutFile "$Dir\$File" -UseBasicParsing
  Write-Host "==> Verifying checksum"
  $want = (Get-Content "$Dir\SHA256SUMS" | Where-Object { $_ -match [regex]::Escape($File) } | Select-Object -First 1) -split "\s+" | Select-Object -First 1
  $got = (Get-FileHash "$Dir\$File" -Algorithm SHA256).Hash.ToLower()
  if (-not $want -or $want.ToLower() -ne $got) { throw "Checksum check FAILED for $File - not installing." }
  Write-Host "    checksum matches"
  Get-Process -Name Postern -ErrorAction SilentlyContinue | Stop-Process -Force
  if ($Purge) { Remove-Item -Recurse -Force "$env:APPDATA\Postern" -ErrorAction SilentlyContinue }
  Write-Host "==> Installing (per user, silent)"
  Start-Process -FilePath "$Dir\$File" -ArgumentList "/S" -Wait
  Write-Host "Done. Postern $Ver is installed. Open it from the Start menu."
  Write-Host "Windows may show a SmartScreen warning the first time: the app is not code-signed (More info > Run anyway)."
} finally { Remove-Item -Recurse -Force $Dir -ErrorAction SilentlyContinue }
