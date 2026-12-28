# Trình khởi chạy Zalo Tự Động Tải Ảnh (1 Chạm — Nạp Extension TRƯỚC khi mở Zalo, đảm bảo 100% luôn hiện Tool)
# Hoạt động trên mọi máy Windows 10/11 có sẵn Chrome hoặc Microsoft Edge, không cần cài Python.

param(
    [string]$InstallDir = "$env:LOCALAPPDATA\ZaloAutoPhotoTool"
)

$ErrorActionPreference = 'SilentlyContinue'

$extDir = Join-Path $InstallDir 'extension'
$profileDir = Join-Path $InstallDir 'Profile'
$logFile = Join-Path $InstallDir 'launch.log'
$port = 29222

function Write-Log([string]$msg) {
    try {
        $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
        Add-Content -Path $logFile -Value "[$ts] $msg" -Encoding UTF8
    } catch {}
}

# Tự động kiểm tra & cập nhật bản mới từ GitHub âm thầm (timeout 3 giây, không làm chậm nếu mất mạng)
$updaterScript = Join-Path $InstallDir 'update_from_github.ps1'
if (Test-Path $updaterScript) {
    try {
        & $updaterScript -InstallDir $InstallDir -Silent | Out-Null
    } catch {}
}

if (-not (Test-Path (Join-Path $extDir 'manifest.json'))) {
    Write-Log "ERROR: Khong tim thay manifest.json tai $extDir"
    exit 1
}

if (-not (Test-Path $profileDir)) {
    New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
}

function Find-BrowserExe {
    $candidates = @(
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    $regChrome = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe' -ErrorAction SilentlyContinue).'(default)'
    if ($regChrome -and (Test-Path $regChrome)) { return $regChrome }
    $regEdge = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe' -ErrorAction SilentlyContinue).'(default)'
    if ($regEdge -and (Test-Path $regEdge)) { return $regEdge }
    return $null
}

function Send-CdpCommand {
    param([string]$WsUrl, [string]$JsonPayload, [int]$TimeoutMs = 8000)
    try {
        $ws = New-Object System.Net.WebSockets.ClientWebSocket
        $cts = New-Object System.Threading.CancellationTokenSource($TimeoutMs)
        $ws.ConnectAsync([Uri]$WsUrl, $cts.Token).GetAwaiter().GetResult() | Out-Null

        $bytes = [System.Text.Encoding]::UTF8.GetBytes($JsonPayload)
        $seg = New-Object System.ArraySegment[byte](,$bytes)
        $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).GetAwaiter().GetResult() | Out-Null

        $recvBuf = New-Object byte[] 8192
        $recvSeg = New-Object System.ArraySegment[byte](,$recvBuf)
        $res = $ws.ReceiveAsync($recvSeg, $cts.Token).GetAwaiter().GetResult()
        $respText = [System.Text.Encoding]::UTF8.GetString($recvBuf, 0, $res.Count)

        try {
            $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, 'done', $cts.Token).GetAwaiter().GetResult() | Out-Null
        } catch {}
        $ws.Dispose()
        return $respText
    } catch {
        Write-Log "CDP Error: $($_.Exception.Message)"
        return ''
    }
}

function Wait-CdpBrowserWs {
    param([int]$DebugPort, [int]$MaxAttempts = 75)
    for ($i = 0; $i -lt $MaxAttempts; $i++) {
        try {
            $ver = Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/version" -TimeoutSec 1
            if ($ver.webSocketDebuggerUrl) { return $ver.webSocketDebuggerUrl }
        } catch {}
        Start-Sleep -Milliseconds 200
    }
    return $null
}

function Invoke-CdpLoadExtension {
    param([int]$DebugPort, [string]$ExtensionPath)

    $wsUrl = Wait-CdpBrowserWs -DebugPort $DebugPort
    if (-not $wsUrl) {
        Write-Log "ERROR: Khong ket noi duoc CDP tren cong $DebugPort"
        return $false
    }

    $payloadJson = (@{
        id = 1
        method = 'Extensions.loadUnpacked'
        params = @{ path = $ExtensionPath }
    } | ConvertTo-Json -Compress)

    for ($try = 1; $try -le 3; $try++) {
        $resp = Send-CdpCommand -WsUrl $wsUrl -JsonPayload $payloadJson
        Write-Log "LoadUnpacked try #$try -> $resp"
        if ($resp -match '"result"') { return $true }
        Start-Sleep -Milliseconds 350
    }
    return $false
}

function Navigate-BlankTabToZalo {
    param([int]$DebugPort)
    for ($i = 0; $i -lt 25; $i++) {
        try {
            $tabs = Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/list" -TimeoutSec 2
            $target = $tabs | Where-Object { $_.type -eq 'page' -and $_.webSocketDebuggerUrl } | Select-Object -First 1
            if ($target) {
                $navJson = '{"id":2,"method":"Page.navigate","params":{"url":"https://chat.zalo.me"}}'
                $r = Send-CdpCommand -WsUrl $target.webSocketDebuggerUrl -JsonPayload $navJson
                Write-Log "Page.navigate -> $r"
                return $true
            }
        } catch {}
        Start-Sleep -Milliseconds 200
    }
    return $false
}

function Reload-ZaloTabsIfOpen {
    param([int]$DebugPort)
    try {
        $tabs = Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/list" -TimeoutSec 2
        foreach ($t in $tabs) {
            if ($t.type -eq 'page' -and $t.url -like '*zalo.me*' -and $t.webSocketDebuggerUrl) {
                $null = Send-CdpCommand -WsUrl $t.webSocketDebuggerUrl -JsonPayload '{"id":3,"method":"Page.reload","params":{"ignoreCache":false}}'
            }
        }
    } catch {}
}

$browser = Find-BrowserExe
if (-not $browser) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show('Không tìm thấy Google Chrome hoặc Microsoft Edge trên máy tính.', 'Zalo Tự Động Tải Ảnh')
    exit 1
}

Write-Log "Start launch_zalo_tool | Browser=$browser | Ext=$extDir"

# Kiểm tra xem cửa sổ Zalo của tool đã đang mở sẵn ở cổng 29222 chưa
$alreadyRunning = $false
try {
    $null = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/version" -TimeoutSec 1
    $alreadyRunning = $true
} catch {}

if (-not $alreadyRunning) {
    # Mở trước với about:blank -> nạp Extension thành công 100% -> SAU ĐÓ mới mở https://chat.zalo.me
    $argsList = @(
        "--user-data-dir=`"$profileDir`"",
        "--remote-debugging-port=$port",
        "--enable-unsafe-extension-debugging",
        "--no-first-run",
        "--no-default-browser-check",
        "--app=about:blank"
    )
    Start-Process -FilePath $browser -ArgumentList $argsList
    $loaded = Invoke-CdpLoadExtension -DebugPort $port -ExtensionPath $extDir
    Start-Sleep -Milliseconds 350
    $navOk = Navigate-BlankTabToZalo -DebugPort $port
    if (-not $navOk) {
        Start-Process -FilePath $browser -ArgumentList @("--user-data-dir=`"$profileDir`"", "--app=https://chat.zalo.me")
    }
    Write-Log "Done initial launch | Loaded=$loaded | NavOk=$navOk"
} else {
    $null = Invoke-CdpLoadExtension -DebugPort $port -ExtensionPath $extDir
    Reload-ZaloTabsIfOpen -DebugPort $port
    Start-Process -FilePath $browser -ArgumentList @("--user-data-dir=`"$profileDir`"", "--app=https://chat.zalo.me")
}
