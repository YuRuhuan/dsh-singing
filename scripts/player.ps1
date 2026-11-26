param(
  [Parameter(Mandatory = $true)][string]$ControlPath
)

$ErrorActionPreference = 'Stop'
$controlDir = Split-Path -Parent $ControlPath
$statusPath = Join-Path $controlDir 'status.json'
$logPath = Join-Path $controlDir 'player.log'
$pidPath = Join-Path $controlDir 'player.pid'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Log([string]$Message) {
  try {
    $line = '{0:yyyy-MM-dd HH:mm:ss.fff} {1}' -f (Get-Date), $Message
    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
  } catch { }
}

function Trim-Log {
  try {
    if ((Test-Path -LiteralPath $logPath) -and (Get-Item -LiteralPath $logPath).Length -gt 262144) {
      Remove-Item -LiteralPath $logPath -Force -ErrorAction SilentlyContinue
    }
  } catch { }
}

function Read-Control {
  for ($i = 0; $i -lt 3; $i++) {
    try {
      $raw = [System.IO.File]::ReadAllText($ControlPath)
      if (-not [string]::IsNullOrWhiteSpace($raw)) {
        return ($raw | ConvertFrom-Json)
      }
    } catch { }
    Start-Sleep -Milliseconds 40
  }
  return $null
}

function Write-Status {
  try {
    $payload = @{
      index = $script:index
      path = $script:currentPath
      positionMs = [int]$script:positionMs
      durationMs = [int]$script:durationMs
      playing = ($script:desired -eq 'playing' -and $script:opened)
      engine = $script:engine
      error = $script:lastError
      seenUpdatedAt = $script:lastControlUpdatedAt
      updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    } | ConvertTo-Json -Compress
    $tmp = "$statusPath.tmp"
    [System.IO.File]::WriteAllText($tmp, $payload, $utf8)
    Move-Item -LiteralPath $tmp -Destination $statusPath -Force -ErrorAction Stop
  } catch { }
}

function Stop-Player {
  try { if ($script:wpf) { $script:wpf.Stop(); $script:wpf.Close() } } catch { }
  try { if ($script:wmp) { $script:wmp.controls.stop(); $script:wmp.close() } } catch { }
  try { Remove-Item -LiteralPath $pidPath -Force -ErrorAction SilentlyContinue } catch { }
  Write-Log 'stopped'
}

# --- single instance -------------------------------------------------------
$mutex = $null
try {
  $mutex = New-Object System.Threading.Mutex($false, 'Local\dsh-singing-player')
  if (-not $mutex.WaitOne(0)) { exit 0 }
} catch { }

try { Set-Content -LiteralPath $pidPath -Value $PID -Encoding ASCII } catch { }
Trim-Log
Write-Log "start pid=$PID"

# --- state -----------------------------------------------------------------
$script:engine = 'none'
$script:wpf = $null
$script:wmp = $null
$script:tracks = @()
$script:index = 0
$script:desired = 'paused'
$script:currentPath = ''
$script:opened = $false
$script:failed = $false
$script:lastError = ''
$script:openStarted = [DateTime]::UtcNow
$script:durationMs = 0
$script:positionMs = 0
$script:volume = 55
$script:seekToken = 0
$script:seekMs = 0
$script:appliedSeekToken = 0
$script:indexToken = 0
$script:appliedIndexToken = -1
$script:lastControlUpdatedAt = 0
$script:lastStatusAt = [DateTime]::MinValue
$script:lastTickAt = [DateTime]::UtcNow
$script:idleExitMinutes = 20
$script:pausedSince = [DateTime]::UtcNow
$script:pausedState = $true
$script:atEndSince = [DateTime]::MinValue
$script:tick = 0
$script:wpfRetries = 0

function Set-Volume {
  $v = [Math]::Max(0, [Math]::Min(100, [int]$script:volume))
  if ($script:engine -eq 'wpf' -and $script:wpf) {
    try { $script:wpf.Volume = $v / 100.0 } catch { }
  } elseif ($script:engine -eq 'wmp' -and $script:wmp) {
    try { $script:wmp.settings.volume = $v } catch { }
  }
}

function Initialize-Wpf {
  Add-Type -AssemblyName PresentationCore
  Add-Type -AssemblyName WindowsBase
  $script:wpf = New-Object System.Windows.Media.MediaPlayer
  $script:wpf.Volume = $script:volume / 100.0
  $script:wpf.add_MediaOpened({
    $script:opened = $true
    $script:failed = $false
    $script:lastError = ''
    $script:wpfRetries = 0
    try { $script:durationMs = [int]$script:wpf.NaturalDuration.TimeSpan.TotalMilliseconds } catch { $script:durationMs = 0 }
    Write-Log "wpf opened $($script:durationMs)ms $($script:currentPath)"
    if ($script:seekPending) {
      try { $script:wpf.Position = [TimeSpan]::FromMilliseconds([Math]::Max(0, [int]$script:seekMs)) } catch { }
      $script:positionMs = [Math]::Max(0, [int]$script:seekMs)
      $script:seekPending = $false
    }
    if ($script:desired -eq 'playing') { try { $script:wpf.Play() } catch { } }
    Write-Status
  })
  $script:wpf.add_MediaFailed({
    param($sender, $args)
    $script:failed = $true
    $message = ''
    try { $message = $args.ErrorException.Message } catch { }
    $script:lastError = $message
    Write-Log "wpf failed: $message"
    Write-Status
  })
  $script:wpf.add_MediaEnded({
    Write-Log 'wpf ended, advancing'
    Advance-Track
  })
  $script:engine = 'wpf'
  Set-Volume
  Write-Log 'wpf engine ready'
}

function Initialize-Wmp {
  try {
    Add-Type -AssemblyName System.Windows.Forms
  } catch { }
  try {
    $script:wmp = New-Object -ComObject WMPlayer.OCX
    $script:wmp.settings.volume = $script:volume
    $script:wmp.settings.setMode('loop', $false)
    $script:wmp.settings.enableErrorDialogs = $false
    $script:engine = 'wmp'
    Write-Log 'wmp engine ready'
  } catch {
    $script:lastError = $_.Exception.Message
    Write-Log "wmp failed: $($_.Exception.Message)"
    $script:engine = 'none'
  }
}

function Advance-Track {
  if ($script:tracks.Count -eq 0) {
    try { $script:wpf.Position = [TimeSpan]::Zero; $script:wpf.Play() } catch { }
    return
  }
  $script:index = ($script:index + 1) % $script:tracks.Count
  $script:currentPath = ''
  $script:opened = $false
  $script:durationMs = 0
  $script:positionMs = 0
  $script:seekPending = $false
  Write-Status
}

function Open-Current {
  if ($script:tracks.Count -eq 0) { return }
  if ($script:index -lt 0 -or $script:index -ge $script:tracks.Count) { $script:index = 0 }
  $target = [string]$script:tracks[$script:index]
  if (-not $target) { return }
  $script:currentPath = $target
  $script:opened = $false
  $script:failed = $false
  $script:lastError = ''
  $script:durationMs = 0
  $script:positionMs = 0
  $script:openStarted = [DateTime]::UtcNow
  if ($script:engine -eq 'wpf') {
    try {
      # Open replaces the previous source; Close here leaves MediaPlayer in a
      # state where the next Open sometimes never raises MediaOpened.
      $script:wpf.Open([uri]$target)
      if ($script:desired -eq 'playing') { $script:wpf.Play() }
      Write-Log "wpf opening $target"
    } catch {
      $script:failed = $true
      $script:lastError = $_.Exception.Message
      Write-Log "wpf open error: $($_.Exception.Message)"
    }
  } elseif ($script:engine -eq 'wmp') {
    try {
      $script:wmp.controls.stop()
      $script:wmp.URL = $target
      if ($script:desired -eq 'playing') { $script:wmp.controls.play() }
      $script:opened = $true
      Write-Log "wmp opening $target"
    } catch {
      $script:lastError = $_.Exception.Message
      Write-Log "wmp open error: $($_.Exception.Message)"
    }
  }
}

function Apply-Seek {
  if (-not $script:opened) { return }
  if ($script:engine -eq 'wpf') {
    try {
      $script:wpf.Position = [TimeSpan]::FromMilliseconds([Math]::Max(0, [int]$script:seekMs))
      $script:positionMs = [Math]::Max(0, [int]$script:seekMs)
    } catch { }
  } elseif ($script:engine -eq 'wmp') {
    try { $script:wmp.controls.currentPosition = [Math]::Max(0, [int]$script:seekMs) / 1000.0 } catch { }
  }
}

function Switch-ToWmp {
  $script:failed = $false
  try { if ($script:wpf) { $script:wpf.Close() } } catch { }
  $script:wpf = $null
  Initialize-Wmp
  if ($script:engine -eq 'wmp') { $script:currentPath = '' }
}

# --- main loop -------------------------------------------------------------
function Invoke-Tick {
  $script:tick++
  $now = [DateTime]::UtcNow
  $delta = [Math]::Max(0, [int]($now - $script:lastTickAt).TotalMilliseconds)
  $script:lastTickAt = $now

  $control = Read-Control
  if ($null -ne $control) {
    if ($null -ne $control.volume) { $script:volume = [int]$control.volume; Set-Volume }
    if ($null -ne $control.idleExitMinutes) { $script:idleExitMinutes = [Math]::Max(1, [int]$control.idleExitMinutes) }
    if ($null -ne $control.updatedAt) { $script:lastControlUpdatedAt = [long]$control.updatedAt }
    $state = [string]$control.state
    if ($state -eq 'quit') {
      Write-Log 'quit requested'
      Stop-Player
      [Environment]::Exit(0)
    }
    if ($state -eq 'playing' -or $state -eq 'paused') { $script:desired = $state }

    if ($null -ne $control.tracks) {
      $list = @()
      foreach ($item in $control.tracks) { if ($item) { $list += [string]$item } }
      $script:tracks = $list
    }

    $token = 0
    if ($null -ne $control.indexToken) { $token = [int]$control.indexToken }
    if ($token -ne $script:appliedIndexToken) {
      $script:appliedIndexToken = $token
      $targetIndex = 0
      if ($null -ne $control.index) { $targetIndex = [int]$control.index }
      if ($script:tracks.Count -gt 0) {
        $targetIndex = (($targetIndex % $script:tracks.Count) + $script:tracks.Count) % $script:tracks.Count
      } else {
        $targetIndex = 0
      }
      if ($targetIndex -ne $script:index) {
        $script:index = $targetIndex
        $script:currentPath = ''
        $script:opened = $false
        $script:durationMs = 0
        $script:positionMs = 0
      }
    }

    $seekToken = 0
    if ($null -ne $control.seekToken) { $seekToken = [int]$control.seekToken }
    if ($seekToken -ne $script:appliedSeekToken) {
      $script:appliedSeekToken = $seekToken
      $script:seekMs = 0
      if ($null -ne $control.seekMs) { $script:seekMs = [int]$control.seekMs }
      $script:seekPending = $true
    }
  }

  # Exit when the plugin stops refreshing the control file.
  if ($script:lastControlUpdatedAt -gt 0) {
    $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $script:lastControlUpdatedAt
    if ($age -gt 45000) {
      Write-Log "control is stale ($([int]$age)ms), exiting"
      Stop-Player
      [Environment]::Exit(0)
    }
  }

  if ($script:engine -eq 'none') {
    Initialize-Wpf
    if ($script:engine -eq 'none') { Initialize-Wmp }
    if ($script:engine -ne 'none') { $script:currentPath = '' }
    return
  }

  if ($script:engine -eq 'wpf') {
    if ($script:failed -and $script:desired -eq 'playing') {
      Write-Log 'wpf unusable, switching to wmp'
      Switch-ToWmp
      return
    }
    if ($script:desired -eq 'playing' -and -not $script:opened -and -not $script:failed -and
        ($now - $script:openStarted).TotalSeconds -gt 12) {
      if ($script:wpfRetries -lt 1) {
        $script:wpfRetries++
        Write-Log 'wpf open timeout, retrying once'
        $script:currentPath = ''
        $script:openStarted = $now
      } else {
        Write-Log 'wpf open timeout again, switching to wmp'
        Switch-ToWmp
        return
      }
    }
  }

  if ($script:tracks.Count -eq 0) {
    if ($script:currentPath -or $script:opened) {
      try { if ($script:wpf) { $script:wpf.Stop(); $script:wpf.Close() } } catch { }
      try { if ($script:wmp) { $script:wmp.controls.stop() } } catch { }
      $script:currentPath = ''
      $script:opened = $false
      $script:durationMs = 0
      $script:positionMs = 0
      $script:seekPending = $false
      Write-Status
    }
  }

  $targetPath = ''
  if ($script:tracks.Count -gt 0 -and $script:index -ge 0 -and $script:index -lt $script:tracks.Count) {
    $targetPath = [string]$script:tracks[$script:index]
  }
  if ($targetPath -and $targetPath -ne $script:currentPath) {
    Open-Current
  }

  if ($script:seekPending -and $script:opened) {
    Apply-Seek
    $script:seekPending = $false
    Write-Status
  }

  if ($script:opened) {
    if ($script:engine -eq 'wpf') {
      if ($script:desired -eq 'playing') {
        try {
          $script:wpf.Play()
          $script:positionMs = [int]$script:wpf.Position.TotalMilliseconds
          if ($script:wpf.NaturalDuration.HasTimeSpan) {
            $duration = $script:wpf.NaturalDuration.TimeSpan.TotalMilliseconds
            if ($duration -gt 0) { $script:durationMs = [int]$duration }
            if ($duration -gt 0 -and $script:positionMs -ge ($duration - 300)) {
              if ($script:atEndSince -eq [DateTime]::MinValue) { $script:atEndSince = $now }
              elseif (($now - $script:atEndSince).TotalMilliseconds -ge 1500) {
                $script:atEndSince = [DateTime]::MinValue
                Advance-Track
              }
            } else {
              $script:atEndSince = [DateTime]::MinValue
            }
          }
        } catch { }
      } else {
        try {
          $script:wpf.Pause()
          $script:positionMs = [int]$script:wpf.Position.TotalMilliseconds
        } catch { }
      }
    } elseif ($script:engine -eq 'wmp') {
      try {
        [System.Windows.Forms.Application]::DoEvents()
        $playState = [int]$script:wmp.playState
        $script:positionMs = [int]($script:wmp.controls.currentPosition * 1000)
        try { $script:durationMs = [int]($script:wmp.currentMedia.duration * 1000) } catch { }
        if ($script:desired -eq 'playing' -and $playState -ne 3) { $script:wmp.controls.play() }
        if ($script:desired -eq 'paused' -and $playState -eq 3) { $script:wmp.controls.pause() }
        if ($script:desired -eq 'playing' -and $playState -eq 1 -and $script:durationMs -gt 0 -and $script:positionMs -ge ($script:durationMs - 1000)) {
          Advance-Track
        }
      } catch {
        Write-Log "wmp tick error: $($_.Exception.Message)"
      }
    }
  } elseif ($script:desired -eq 'playing' -and $script:positionMs -gt 0) {
    # Keep the last known position while the player is reopening.
    $script:positionMs = $script:positionMs
  }

  if (($now - $script:lastStatusAt).TotalMilliseconds -ge 500) {
    $script:lastStatusAt = $now
    Write-Status
  }

  if ($script:tick % 20 -eq 0) {
    Write-Log "status desired=$($script:desired) engine=$($script:engine) opened=$($script:opened) pos=$($script:positionMs)ms"
  }

  if ($script:desired -eq 'paused') {
    if (-not $script:pausedState) {
      $script:pausedState = $true
      $script:pausedSince = $now
    } elseif (($now - $script:pausedSince).TotalMinutes -ge $script:idleExitMinutes) {
      Write-Log "idle for $($script:idleExitMinutes) min, exiting"
      Stop-Player
      [Environment]::Exit(0)
    }
  } else {
    $script:pausedState = $false
  }
}

try {
  Initialize-Wpf
} catch {
  Write-Log "wpf init failed: $($_.Exception.Message)"
  $script:engine = 'none'
  $script:lastError = $_.Exception.Message
}
if ($script:engine -eq 'none') { Initialize-Wmp }

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(250)
$timer.add_Tick({ Invoke-Tick })
$timer.Start()
Write-Log 'dispatcher running'
Write-Status

try {
  [System.Windows.Threading.Dispatcher]::Run()
} catch {
  Write-Log "dispatcher stopped: $($_.Exception.Message)"
}

Stop-Player
