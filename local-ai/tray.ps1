param([switch]$Auto)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:LOCALAPPDATA 'CACTUS_LINK_AI_GATEWAY'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$mutex=[System.Threading.Mutex]::new($false,'Local\CACTUS_LINK_AI_TRAY')
try {$acquired=$mutex.WaitOne(0)} catch [System.Threading.AbandonedMutexException] {$acquired=$true}
if (!$acquired) { if (!$Auto) {[System.Windows.Forms.MessageBox]::Show('CACTUS AI уже запущен. Иконка находится рядом с часами.','CACTUS AI') | Out-Null}; $mutex.Dispose(); exit }
$script:proc=$null
$script:notify=$null
$script:timer=$null
$script:closing=$false
$script:restartAt=[DateTime]::MinValue
$shortcutPath=Join-Path ([Environment]::GetFolderPath('Startup')) 'CACTUS LINK AI.lnk'
$ps=Join-Path $PSHOME 'powershell.exe'
function Install-Autostart {
    $shell=New-Object -ComObject WScript.Shell
    $link=$shell.CreateShortcut($shortcutPath)
    $link.TargetPath=$ps
    $link.Arguments='-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -STA -File "'+$PSCommandPath+'" -Auto'
    $link.WorkingDirectory=$root
    $link.Description='CACTUS LINK — local Qwen host'
    $link.Save()
}
function Start-HostProcess {
    $launcher=Get-Command py.exe -ErrorAction SilentlyContinue
    $launchArgs='-3 -u "'+(Join-Path $PSScriptRoot 'pull_agent.py')+'"'
    if (!$launcher) { $launcher=Get-Command python.exe -ErrorAction SilentlyContinue; $launchArgs='-u "'+(Join-Path $PSScriptRoot 'pull_agent.py')+'"' }
    if (!$launcher) {throw 'Python 3.10+ не найден.'}
    $script:proc=Start-Process -FilePath $launcher.Source -ArgumentList $launchArgs -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dir 'launcher-output.log') -RedirectStandardError (Join-Path $dir 'launcher-error.log') -PassThru
    $script:restartAt=[DateTime]::Now.AddSeconds(60)
}
function Read-State {
    try { Get-Content (Join-Path $dir 'status.json') -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $null }
}
function Show-State {
    $s=Read-State
    $message=if($s){$s.message}else{'Запуск CACTUS AI…'}
    if (!$script:proc -or $script:proc.HasExited) { $message += "`nПроцесс остановлен. Повторный запуск — автоматически или из меню." }
    [System.Windows.Forms.MessageBox]::Show($message+"`n`nМодель: qwen3.5:4b`nЖурнал: "+(Join-Path $dir 'host.log'),'CACTUS LINK AI') | Out-Null
}
try {
    $script:notify=New-Object System.Windows.Forms.NotifyIcon
    $script:notify.Icon=[System.Drawing.SystemIcons]::Information
    $script:notify.Text='CACTUS AI — запуск'
    $menu=New-Object System.Windows.Forms.ContextMenuStrip
    $statusItem=$menu.Items.Add('Состояние')
    $statusItem.add_Click({Show-State})
    $logs=$menu.Items.Add('Открыть журналы')
    $logs.add_Click({Start-Process explorer.exe -ArgumentList ('"'+$dir+'"')})
    $autostart=$menu.Items.Add('Запускать вместе с Windows')
    $autostart.Checked=Test-Path $shortcutPath
    $autostart.add_Click({try{if(Test-Path $shortcutPath){Remove-Item $shortcutPath -Force;$autostart.Checked=$false}else{Install-Autostart;$autostart.Checked=$true}}catch{[System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'CACTUS AI')|Out-Null}})
    $exitItem=$menu.Items.Add('Остановить ИИ и выйти')
    $exitItem.add_Click({if(!$script:closing){$script:closing=$true;New-Item -ItemType File -Force -Path (Join-Path $dir 'stop.request')|Out-Null;$exitItem.Enabled=$false;$statusItem.Text='Останавливаю…'}})
    $script:notify.ContextMenuStrip=$menu
    $script:notify.add_DoubleClick({Show-State})
    $script:notify.Visible=$true
    if (!$Auto) {Install-Autostart;$autostart.Checked=$true}
    Start-HostProcess
    $script:notify.ShowBalloonTip(4000,'CACTUS AI','Автоматическое подключение запущено. Состояние доступно в трее.',[System.Windows.Forms.ToolTipIcon]::Info)
    $script:last=''
    $script:timer=New-Object System.Windows.Forms.Timer
    $script:timer.Interval=2000
    $script:timer.add_Tick({
        if($script:closing){if(!$script:proc -or $script:proc.HasExited){[System.Windows.Forms.Application]::Exit()};return}
        if($script:proc -and $script:proc.HasExited -and [DateTime]::Now -ge $script:restartAt){try{Start-HostProcess}catch{$script:restartAt=[DateTime]::Now.AddMinutes(1)}}
        $s=Read-State
        if(!$s){return}
        $code=if($script:proc -and !$script:proc.HasExited){$s.state}else{'error'}
        $title=switch($code){'online'{'Qwen в сети'} 'error'{'Требуется проверка'} 'stopped'{'Остановлен'} default{'Подключение…'}}
        $script:notify.Text='CACTUS AI — '+$title
        $script:notify.Icon=switch($code){'online'{[System.Drawing.SystemIcons]::Information} 'error'{[System.Drawing.SystemIcons]::Warning} default{[System.Drawing.SystemIcons]::Application}}
        if($script:last -ne $code -and ($code -eq 'online' -or $code -eq 'error')){$script:notify.ShowBalloonTip(4000,'CACTUS AI',$s.message,[System.Windows.Forms.ToolTipIcon]::Info)}
        $script:last=$code
    })
    $script:timer.Start()
    [System.Windows.Forms.Application]::Run()
} catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'CACTUS AI')|Out-Null }
finally {if($script:timer){$script:timer.Stop();$script:timer.Dispose()};if($script:notify){$script:notify.Visible=$false;$script:notify.Dispose()};if($script:proc -and !$script:proc.HasExited){New-Item -ItemType File -Force -Path (Join-Path $dir 'stop.request')|Out-Null};$mutex.ReleaseMutex();$mutex.Dispose()}
