# Install or update Postern on Windows 10/11 from the latest release (checksum verified, no admin needed).
#   irm https://github.com/infrahomeserver-max/postern/releases/latest/download/install.ps1 | iex
#   & ([scriptblock]::Create((irm https://github.com/infrahomeserver-max/postern/releases/latest/download/install.ps1))) -Tag v0.2.1
# The output follows the timestamped-log style of docs/CLI_STYLE.md: a clock time, a coloured symbol, the message, how long it took.
param([string]$Tag = "", [switch]$Purge)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$Repo = if ($env:POSTERN_REPO) { $env:POSTERN_REPO } else { "infrahomeserver-max/postern" }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Live = -not [Console]::IsOutputRedirected
$T0 = Get-Date
$Ind = " " * 13
# Symbols are built from code points, so the file stays plain ASCII and survives any download encoding.
$DotS = [string][char]0x25CF; $OkS = [string][char]0x2714; $NoS = [string][char]0x2716; $Mid = [string][char]0x00B7; $Line = [string][char]0x2501; $Head = [string][char]0x257A
function Dur([double]$s) { $s = [int]$s; if ($s -ge 3600) { "{0}h {1:00}m" -f [int][math]::Floor($s / 3600), [int][math]::Floor(($s % 3600) / 60) } elseif ($s -ge 60) { "{0}m {1:00}s" -f [int][math]::Floor($s / 60), ($s % 60) } else { "${s}s" } }
function Size([double]$b) { $u = "B", "KB", "MB", "GB"; $i = 0; while ($b -ge 1024 -and $i -lt 3) { $b /= 1024; $i++ }; if ($i -eq 0) { "{0:0} {1}" -f $b, $u[$i] } else { "{0:0.0} {1}" -f $b, $u[$i] } }
function Ev([string]$Sym, [string]$Colour, [string]$Msg, [string]$Took = "", [string]$MsgColour = "") {
  Write-Host -NoNewline ((Get-Date).ToString("HH:mm:ss") + "  ") -ForegroundColor DarkGray
  Write-Host -NoNewline "$Sym  " -ForegroundColor $Colour
  if ($MsgColour) { Write-Host -NoNewline $Msg -ForegroundColor $MsgColour } else { Write-Host -NoNewline $Msg }
  if ($Took) { Write-Host -NoNewline "   $Took" -ForegroundColor DarkGray }
  Write-Host ""
}
function Rule { Write-Host (([string][char]0x2500) * 78) -ForegroundColor DarkGray }
function Step([string]$m) { Ev $DotS Cyan $m "" White }
function Ok([string]$m, [string]$took = "") { Ev $OkS Green $m $took }
function Warn([string]$m) { Ev "!" Yellow $m }
function Fail([string]$m) { Ev $NoS Red $m "" Red; throw $m }
function Bar([int]$pct, [int]$w = 20) { $f = [int][math]::Floor($pct * $w / 100); if ($f -ge $w) { $Line * $w } else { ($Line * $f) + $Head + ($Line * ($w - $f - 1)) } }
# Download with a live line (a real percentage: bytes received of the size the server reports). Plain lines when the output is not a terminal.
function Get-File([string]$Url, [string]$Dest, [string]$Label) {
  $t = Get-Date; $req = [Net.HttpWebRequest]::Create($Url); $resp = $req.GetResponse(); $total = $resp.ContentLength
  $in = $resp.GetResponseStream(); $out = [IO.File]::Create($Dest); $buf = New-Object byte[] 65536; $done = 0; $last = Get-Date
  try {
    while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
      $out.Write($buf, 0, $n); $done += $n
      if ($Live -and ((Get-Date) - $last).TotalMilliseconds -gt 250) {
        $last = Get-Date; $e = ((Get-Date) - $t).TotalSeconds; $spd = if ($e -gt 0) { Size ($done / $e) } else { "0 B" }
        $pct = if ($total -gt 0) { [int][math]::Min(100, $done * 100 / $total) } else { 0 }
        [Console]::Write("`r" + $Ind + (Bar $pct) + ("  {0,3}%  " -f $pct) + (Size $done) + " / " + (Size $total) + "  $spd/s  " + (Dur $e) + "    ")
      }
    }
  } finally { $out.Close(); $in.Close(); $resp.Close() }
  if ($Live) { [Console]::Write("`r" + (" " * 78) + "`r") }
  Ok "$Label  $(Size $done)" (Dur ((Get-Date) - $t).TotalSeconds)
}
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
Write-Host ""
Write-Host -NoNewline "Postern installer" -ForegroundColor White; Write-Host "  $Mid  Windows" -ForegroundColor DarkGray
Rule
Step "Finding the release"
if (-not $Tag) {
  $r = [System.Net.WebRequest]::Create("https://github.com/$Repo/releases/latest"); $r.AllowAutoRedirect = $false
  $loc = $r.GetResponse().Headers["Location"]; $Tag = ($loc -split "/")[-1]
}
if ($Tag -notmatch '^v\d') { Fail "No published release found. Check https://github.com/$Repo/releases" }
$Ver = $Tag.TrimStart("v"); $File = "Postern-Setup-$Ver-windows-x64.exe"
Ok "$Tag $Mid $File"
$Dir = Join-Path ([IO.Path]::GetTempPath()) ("postern-" + [guid]::NewGuid().ToString("N")); New-Item -ItemType Directory -Path $Dir | Out-Null
try {
  $Url = "https://github.com/$Repo/releases/download/$Tag"
  Step "Downloading"
  Invoke-WebRequest "$Url/SHA256SUMS" -OutFile "$Dir\SHA256SUMS" -UseBasicParsing
  Get-File "$Url/$File" "$Dir\$File" $File
  Step "Verifying"
  $want = (Get-Content "$Dir\SHA256SUMS" | Where-Object { $_ -match [regex]::Escape($File) } | Select-Object -First 1) -split "\s+" | Select-Object -First 1
  $got = (Get-FileHash "$Dir\$File" -Algorithm SHA256).Hash.ToLower()
  if (-not $want -or $want.ToLower() -ne $got) { Fail "Checksum check FAILED for $File. Nothing was installed." }
  Ok "checksum matches"
  Step "Installing (per user, silent)"
  Get-Process -Name Postern -ErrorAction SilentlyContinue | Stop-Process -Force
  if ($Purge) { Warn "-Purge: deleting your Postern data"; Remove-Item -Recurse -Force "$env:APPDATA\Postern" -ErrorAction SilentlyContinue }
  $t = Get-Date; Start-Process -FilePath "$Dir\$File" -ArgumentList "/S" -Wait
  Ok "Postern installed" (Dur ((Get-Date) - $t).TotalSeconds)
  Warn "Windows may show a SmartScreen warning the first time: the app is not code-signed (More info > Run anyway)"
  Rule
  Ev $OkS Green "Postern $Ver is installed" ("total " + (Dur ((Get-Date) - $T0).TotalSeconds)) Green
  Write-Host "$Ind Open it from the Start menu."
} finally { Remove-Item -Recurse -Force $Dir -ErrorAction SilentlyContinue }
