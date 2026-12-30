# Scarica Node.js (solo la prima volta) nella cartella "runtime".
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$base = 'https://nodejs.org/dist/latest-v24.x'
Write-Host 'Prima installazione: scarico Node.js (serve internet solo questa volta)...'
$sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content -split "`n"
$line = $sums | Where-Object { $_ -match "win-$arch\.zip$" } | Select-Object -First 1
$hash, $file = $line.Trim() -split '\s+'
$zip = Join-Path $env:TEMP $file
Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash.ToUpper()) { throw 'Download danneggiato, riprova.' }
$tmp = Join-Path $env:TEMP 'node-gestionale'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive $zip $tmp
New-Item -ItemType Directory -Force runtime | Out-Null
Copy-Item (Join-Path (Get-ChildItem $tmp | Select-Object -First 1).FullName 'node.exe') 'runtime\node.exe'
Remove-Item $zip, $tmp -Recurse -Force
