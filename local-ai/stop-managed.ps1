# Stop only the CACTUS LINK-managed tray/host, never other Ollama or cloudflared instances.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'CACTUS_LINK_AI_GATEWAY'
$startup=Join-Path ([Environment]::GetFolderPath('Startup')) 'CACTUS LINK AI.lnk'
$paths=@((Join-Path $root 'local-ai\tray.ps1'))
if(Test-Path $startup){
    try{$shell=New-Object -ComObject WScript.Shell;$old=$shell.CreateShortcut($startup).WorkingDirectory
        if($old -and (Test-Path (Join-Path $old 'local-ai\tray.ps1'))){$paths+=Join-Path $old 'local-ai\tray.ps1'}
    }catch{}
}
foreach($p in (Get-CimInstance Win32_Process -Filter "Name='powershell.exe'")){
    if($p.ProcessId -eq $PID -or !$p.CommandLine){continue}
    foreach($path in $paths){
        if($p.CommandLine -match ('(?i)'+[regex]::Escape($path)+'(?="|\s|$)')){
            Stop-Process -Id $p.ProcessId -ErrorAction SilentlyContinue;break
        }
    }
}
if(!(Test-Path $dir)){exit 0}
New-Item -ItemType File -Force -Path (Join-Path $dir 'stop.request')|Out-Null
$lock=Join-Path $dir 'host.lock'
$deadline=(Get-Date).AddSeconds(180)
while($true){
    try{$f=[IO.File]::Open($lock,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None);$f.Dispose();break}
    catch [IO.IOException]{
        if((Get-Date) -ge $deadline){throw 'CACTUS AI is still processing a local request. Update stopped; retry when it is finished.'}
        Start-Sleep -Seconds 1
    }
}
Remove-Item (Join-Path $dir 'stop.request') -Force -ErrorAction SilentlyContinue
Write-Host 'Previous CACTUS AI manager stopped.'
