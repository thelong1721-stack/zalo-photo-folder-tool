# Trình khởi chạy Zalo Tự Động Tải Ảnh (1 Chạm — Không cần cài Extension thủ công)
# Hoạt động trên mọi máy Windows 10/11 có sẵn Chrome hoặc Microsoft Edge, không cần cài thêm Python.

param(
    [string]$InstallDir = "$env:LOCALAPPDATA\ZaloAutoPhotoTool"
)

$ErrorActionPreference = 'SilentlyContinue'

$extDir = Join-Path $InstallDir 'extension'
$profileDir = Join-Path $InstallDir 'Profile'
$port = 29222

# Tự động kiểm tra & cập nhật bản mới từ GitHub âm thầm (timeout 3 giây, không làm chậm nếu mất mạng)
$updaterScript = Join-Path $InstallDir 'update_from_github.ps1'
if (Test-Path $updaterScript) {
    try {
        & $updaterScript -InstallDir $InstallDir -Silent | Out-Null
    } catch {}
}

if (-not (Test-Path (Join-Path $extDir 'manifest.json'))) {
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

function Invoke-CdpLoadExtension {
    param([int]$DebugPort, [string]$ExtensionPath)

    $wsUrl = $null
    for ($i = 0; $i -lt 40; $i++) {
        try {
            $ver = Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/version" -TimeoutSec 1
            if ($ver.webSocketDebuggerUrl) {
                $wsUrl = $ver.webSocketDebuggerUrl
                break
            }
        } catch {}
        Start-Sleep -Milliseconds 200
    }
    if (-not $wsUrl) { return $false }

    try {
        $ws = New-Object System.Net.WebSockets.ClientWebSocket
        $cts = New-Object System.Threading.CancellationTokenSource(8000)
        $ws.ConnectAsync([Uri]$wsUrl, $cts.Token).GetAwaiter().GetResult() | Out-Null

        $payloadObj = @{
            id = 1
            method = 'Extensions.loadUnpacked'
            params = @{ path = $ExtensionPath }
        }
        $json = $payloadObj | ConvertTo-Json -Compress
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
        $seg = New-Object System.ArraySegment[byte](,$bytes)
        $ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).GetAwaiter().GetResult() | Out-Null

        $recvBuf = New-Object byte[] 4096
        $recvSeg = New-Object System.ArraySegment[byte](,$recvBuf)
        $res = $ws.ReceiveAsync($recvSeg, $cts.Token).GetAwaiter().GetResult()
        $respText = [System.Text.Encoding]::UTF8.GetString($recvBuf, 0, $res.Count)

        try {
            $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, 'done', $cts.Token).GetAwaiter().GetResult() | Out-Null
        } catch {}
        $ws.Dispose()

        return ($respText -match '"result"')
    } catch {
        return $false
    }
}

function Reload-ZaloTabsIfNeeded {
    param([int]$DebugPort)
    try {
        $tabs = Invoke-RestMethod -Uri "http://127.0.0.1:$DebugPort/json/list" -TimeoutSec 2
        foreach ($t in $tabs) {
            if ($t.url -like '*chat.zalo.me*' -and $t.webSocketDebuggerUrl) {
                $ws = New-Object System.Net.WebSockets.ClientWebSocket
                $cts = New-Object System.Threading.CancellationTokenSource(4000)
                $ws.ConnectAsync([Uri]$t.webSocketDebuggerUrl, $cts.Token).GetAwaiter().GetResult() | Out-Null
                $msg = '{"id":2,"method":"Page.reload","params":{"ignoreCache":false}}'
                $b = [System.Text.Encoding]::UTF8.GetBytes($msg)
                $ws.SendAsync((New-Object System.ArraySegment[byte](,$b)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $cts.Token).GetAwaiter().GetResult() | Out-Null
                Start-Sleep -Milliseconds 150
                $ws.Dispose()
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

# Kiểm tra xem cửa sổ Zalo của tool đã đang mở sẵn ở cổng 29222 chưa
$alreadyRunning = $false
try {
    $null = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/version" -TimeoutSec 1
    $alreadyRunning = $true
} catch {}

if (-not $alreadyRunning) {
    $argsList = @(
        "--user-data-dir=`"$profileDir`"",
        "--remote-debugging-port=$port",
        "--enable-unsafe-extension-debugging",
        "--no-first-run",
        "--no-default-browser-check",
        "--app=https://chat.zalo.me"
    )
    Start-Process -FilePath $browser -ArgumentList $argsList
    $loaded = Invoke-CdpLoadExtension -DebugPort $port -ExtensionPath $extDir
    if ($loaded) {
        Start-Sleep -Milliseconds 600
        Reload-ZaloTabsIfNeeded -DebugPort $port
    }
} else {
    # Nếu đã đang chạy, đảm bảo extension đã nạp và đưa cửa sổ lên trước
    $null = Invoke-CdpLoadExtension -DebugPort $port -ExtensionPath $extDir
    $argsOpen = @(
        "--user-data-dir=`"$profileDir`"",
        "--app=https://chat.zalo.me"
    )
    Start-Process -FilePath $browser -ArgumentList $argsOpen
}
