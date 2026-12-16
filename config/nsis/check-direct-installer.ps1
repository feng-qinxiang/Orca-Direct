$ErrorActionPreference = 'Stop'
$work = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP ([guid]::NewGuid()))
$probe = Join-Path $work 'probe.exe'
$compiler = node -e "const r=require('node:module').createRequire(require.resolve('electron-builder'));r('app-builder-lib/out/toolsets/windows').getMakeNsisPath().then(t=>console.log(t.path))"
if ($LASTEXITCODE -ne 0) { throw 'Cannot locate the NSIS compiler' }
& $compiler /V2 /WX /INPUTCHARSET UTF8 "/DPROBE_OUT=$probe" "$PSScriptRoot\check-direct-installer.nsi"
if ($LASTEXITCODE -ne 0) { throw 'Cannot compile the file check' }

function Assert-InstallerCheck([string]$scenario, [int]$expected) {
  $result = Start-Process -FilePath $probe -Wait -PassThru
  if ($result.ExitCode -ne $expected) { throw "$scenario returned $($result.ExitCode), expected $expected" }
  Write-Host "Passed $scenario"
}

Assert-InstallerCheck 'fresh install' 0
$invalid = Start-Process -FilePath $probe -ArgumentList '/DirectPID=0' -Wait -PassThru
if ($invalid.ExitCode -ne 2) { throw 'Failed to reject a missing updater window' }
$target = New-Item -ItemType Directory -Path (Join-Path $work 'test install')
$resources = New-Item -ItemType Directory -Path (Join-Path $target 'resources')
$archive = Join-Path $resources 'app.asar'
[IO.File]::WriteAllText($archive, 'fixture')
$other = Join-Path $work 'Orca Direct.exe'
$installed = Join-Path $target 'Orca Direct.exe'
Copy-Item (Get-Command node.exe).Source $other
Copy-Item $other $installed
$hostProcess = Start-Process -FilePath $other -ArgumentList '-e "setTimeout(()=>{},60000)"' -WindowStyle Hidden -PassThru
try {
  Assert-InstallerCheck 'same name outside install directory' 0
  $appProcess = Start-Process -FilePath $installed -ArgumentList '-e "setTimeout(()=>{},60000)"' -WindowStyle Hidden -PassThru
  try {
    Assert-InstallerCheck 'running installed executable' 2
    if ($appProcess.HasExited) { throw 'Guard terminated the installed process' }
  } finally {
    if (!$appProcess.HasExited) { $appProcess.Kill(); $appProcess.WaitForExit() }
  }
  $lock = [IO.File]::Open($archive, 'Open', 'Read', 'None')
  try {
    $waiting = Start-Process -FilePath $probe -PassThru
    if ($waiting.WaitForExit(500)) { throw 'Installer did not wait for the application to exit' }
  } finally { $lock.Dispose() }
  if (!$waiting.WaitForExit(8000) -or $waiting.ExitCode -ne 0) { throw 'Installer did not resume after unlock' }
  Write-Host 'Passed graceful exit without retry'
  foreach ($file in @($installed, $archive)) {
    $lock = [IO.File]::Open($file, 'Open', 'Read', 'None')
    try { Assert-InstallerCheck "locked $file" 2 } finally { $lock.Dispose() }
    Assert-InstallerCheck "released $file" 0
  }
  if ($hostProcess.HasExited) { throw 'The unrelated process did not survive the check' }
} finally {
  if (!$hostProcess.HasExited) { $hostProcess.Kill() }
}
