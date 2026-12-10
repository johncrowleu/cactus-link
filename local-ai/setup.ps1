param([switch]$StartGateway)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'CACTUS_LINK_AI_GATEWAY'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$keyPath=Join-Path $dir 'gateway-token.txt'
$modelPath=Join-Path $dir 'model.txt'
if (!(Test-Path $keyPath)) {
    $bytes=New-Object byte[] 32
    $rng=[System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {$rng.GetBytes($bytes)} finally {$rng.Dispose()}
    [System.IO.File]::WriteAllText($keyPath, [Convert]::ToBase64String($bytes))
}
$token=[System.IO.File]::ReadAllText($keyPath).Trim()
if ($token.Length -lt 32) {throw 'Invalid local token; restore the original or set a new one and reconnect.'}
if ($StartGateway) {
    if (!(Test-Path $modelPath)) {[IO.File]::WriteAllText($modelPath,'qwen3.5:4b')}
    $model=[IO.File]::ReadAllText($modelPath).Trim()
    $env:AI_GATEWAY_TOKEN=$token
    $env:AI_ALLOWED_MODELS=$model
    Write-Host "Ollama model: $model. Gateway at 127.0.0.1:8768. Keep this window open."
    if (Get-Command py -ErrorAction SilentlyContinue) {& py -3 (Join-Path $PSScriptRoot 'gateway.py')}
    elseif (Get-Command python -ErrorAction SilentlyContinue) {& python (Join-Path $PSScriptRoot 'gateway.py')}
    else {throw 'Install Python 3.10+ first.'}
    if ($LASTEXITCODE -ne 0) {throw 'Gateway stopped with an error.'}
    exit
}
Push-Location $root
try {
    if (!(Test-Path 'wrangler.manual.jsonc') -or !(Test-Path 'private-data/cloudflare-only.json')) {throw 'Connect this existing LINK installation first using 00_CONNECT_THIS_PC.bat.'}
    $wrangler='node_modules/wrangler/bin/wrangler.js'
    if (!(Test-Path $wrangler)) {throw 'Run the regular update or install dependencies before linking AI.'}
    $url=(Read-Host 'HTTPS address of your Cloudflare Tunnel (no /api/chat)').Trim().TrimEnd('/')
    $uri=$null
    if (![uri]::TryCreate($url,[UriKind]::Absolute,[ref]$uri) -or $uri.Scheme -ne 'https' -or $uri.AbsolutePath -ne '/' -or $uri.Query -or $uri.Fragment -or $uri.UserInfo) {throw 'Enter only an HTTPS origin.'}
    $model=Read-Host 'Exact local model name from ollama list (Enter = qwen3.5:4b)'
    if (!$model) {$model='qwen3.5:4b'}
    if ($model -notmatch '^[A-Za-z0-9._/-]+:[A-Za-z0-9._-]+$') {throw 'Invalid model name.'}
    $payload=@{AI_LOCAL_URL=$url;AI_LOCAL_TOKEN=$token;AI_LOCAL_MODEL=$model} | ConvertTo-Json -Compress
    Write-Host 'Saving only AI connection secrets to the existing test Worker. No database changes.'
    $payload | & node $wrangler secret bulk --config wrangler.manual.jsonc
    if ($LASTEXITCODE -ne 0) {throw 'Failed to save Worker AI secrets.'}
    [IO.File]::WriteAllText($modelPath,$model)
    Write-Host 'Connected. Start or restart the local gateway and tunnel.'
} finally {Pop-Location}
