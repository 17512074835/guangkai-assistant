# 广开智能答题助手：Serveo 隧道守护
# 每 20 秒检查公网地址是否可用；失效则重启 ssh 隧道并把新地址写入链接文件。
$ErrorActionPreference = 'Continue'
$ssh = 'C:\Windows\System32\OpenSSH\ssh.exe'
$linkFile = 'D:\期末练习\广开助手-当前链接.txt'
$logFile = 'D:\期末练习\广开助手-隧道日志.txt'
$localPort = 4174

function Log($m) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m
  Add-Content -Path $logFile -Value $line -Encoding UTF8
}

function Get-CurrentUrl {
  if (Test-Path $linkFile) {
    $t = (Get-Content $linkFile -Raw -Encoding UTF8).Trim()
    if ($t -match '^https://\S+$') { return $t }
  }
  return $null
}

function Start-Tunnel {
  Get-Process ssh -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $out = Join-Path $env:TEMP 'gk-tunnel-out.log'
  $err = Join-Path $env:TEMP 'gk-tunnel-err.log'
  Remove-Item $out, $err -Force -ErrorAction SilentlyContinue
  $p = Start-Process -FilePath $ssh -ArgumentList '-T', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null',
    '-o', 'ServerAliveInterval=30', '-o', 'ExitOnForwardFailure=yes', '-R', "80:127.0.0.1:$localPort", 'serveo.net' `
    -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
  $deadline = (Get-Date).AddSeconds(25)
  $url = $null
  while ((Get-Date) -lt $deadline -and -not $url) {
    Start-Sleep -Milliseconds 700
    $txt = ''
    if (Test-Path $out) { $txt += (Get-Content $out -Raw -ErrorAction SilentlyContinue) }
    if (Test-Path $err) { $txt += (Get-Content $err -Raw -ErrorAction SilentlyContinue) }
    if ($txt) {
      $txt = $txt -replace '\x1b\[[0-9;?]*[a-zA-Z]', ''
      $m = [regex]::Match($txt, 'https://[a-z0-9.-]+\.serveousercontent\.com')
      if ($m.Success) { $url = $m.Value }
    }
  }
  if (-not $url) { return $null }
  Set-Content -Path $linkFile -Value $url -Encoding UTF8
  Log ("tunnel url -> {0}" -f $url)
  return $url
}

Log "watcher start"
$url = Get-CurrentUrl
$proc = Get-Process ssh -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $url -or -not $proc) { $url = Start-Tunnel }

while ($true) {
  Start-Sleep -Seconds 20
  $ok = $false
  if ($url) {
    try {
      $code = & curl.exe -s -m 15 -o NUL -w '%{http_code}' "$url/"
      if ($code -eq '200') { $ok = $true }
    } catch { }
  }
  if ($ok) { continue }
  Log ("url {0} unhealthy ({1}), restarting tunnel" -f $url, $code)
  $url = Start-Tunnel
}
