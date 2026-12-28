# Bộ Tự Động Cập Nhật Từ GitHub — Zalo Tự Động Tải Ảnh & Video (Dev: Thế Long)
# Không cần cài Git hay Python trên máy khách! Tự kiểm tra version.json và tải gói mới nhất từ GitHub.

param(
    [string]$InstallDir = "$env:LOCALAPPDATA\ZaloAutoPhotoTool",
    [switch]$Silent,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Compare-SemVer([string]$v1, [string]$v2) {
    try {
        $a = ($v1.Trim().TrimStart('v') -split '\.') | ForEach-Object { [int]$_ }
        $b = ($v2.Trim().TrimStart('v') -split '\.') | ForEach-Object { [int]$_ }
        $max = [Math]::Max($a.Count, $b.Count)
        for ($i = 0; $i -lt $max; $i++) {
            $va = if ($i -lt $a.Count) { $a[$i] } else { 0 }
            $vb = if ($i -lt $b.Count) { $b[$i] } else { 0 }
            if ($va -gt $vb) { return 1 }
            if ($va -lt $vb) { return -1 }
        }
        return 0
    } catch {
        return 0
    }
}

function Write-Info([string]$msg, [string]$color = 'Cyan') {
    if (-not $Silent) { Write-Host $msg -ForegroundColor $color }
}

$localVerFile = Join-Path $InstallDir 'version.json'
if (-not (Test-Path $localVerFile)) {
    # Thử tìm version.json ngay cạnh script nếu chạy trực tiếp từ thư mục giải nén
    $fallback = Join-Path $PSScriptRoot 'version.json'
    if (Test-Path $fallback) {
        $localVerFile = $fallback
        if (-not (Test-Path (Join-Path $InstallDir 'extension\manifest.json'))) {
            $InstallDir = $PSScriptRoot
        }
    } else {
        Write-Info '[!] Không tìm thấy file version.json để kiểm tra cập nhật.' 'Yellow'
        exit 0
    }
}

$localCfg = Get-Content -LiteralPath $localVerFile -Raw -Encoding UTF8 | ConvertFrom-Json
$repo = ($localCfg.github_repo + '').Trim()
$branch = if ($localCfg.branch) { $localCfg.branch.Trim() } else { 'main' }
$localVer = if ($localCfg.version) { $localCfg.version.Trim() } else { '1.0.0' }

if (-not $repo -or $repo -like 'CHUA_CAU_HINH*') {
    Write-Info '[!] Chưa cấu hình địa chỉ kho GitHub trong version.json (github_repo).' 'Yellow'
    exit 0
}

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {}

$rawVerUrl = "https://raw.githubusercontent.com/$repo/$branch/version.json?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
Write-Info "Đang kiểm tra bản cập nhật từ GitHub ($repo)..." 'Cyan'

try {
    $timeout = if ($Silent) { 3 } else { 10 }
    $remoteCfg = Invoke-RestMethod -Uri $rawVerUrl -TimeoutSec $timeout -Headers @{ 'User-Agent' = 'ZaloAutoPhotoTool-Updater' }
} catch {
    Write-Info "[!] Không kết nối được GitHub (hoặc repo chưa công khai): $($_.Exception.Message)" 'Yellow'
    exit 0
}

$remoteVer = if ($remoteCfg.version) { ($remoteCfg.version + '').Trim() } else { '' }
if (-not $remoteVer) {
    Write-Info '[!] File version.json trên GitHub không hợp lệ.' 'Yellow'
    exit 0
}

$cmp = Compare-SemVer $remoteVer $localVer
if ($cmp -le 0 -and -not $Force) {
    Write-Info "[OK] Bạn đang dùng phiên bản mới nhất: v$localVer" 'Green'
    exit 0
}

Write-Info "Phát hiện bản mới: v$localVer -> v$remoteVer!" 'Green'
if ($remoteCfg.changelog) {
    Write-Info "Nội dung cập nhật: $($remoteCfg.changelog)" 'White'
}

$zipUrl = "https://github.com/$repo/archive/refs/heads/$branch.zip"
$tmpRoot = Join-Path $env:TEMP ('zft_update_' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$zipFile = Join-Path $tmpRoot 'update.zip'
$extractDir = Join-Path $tmpRoot 'extracted'

try {
    New-Item -ItemType Directory -Path $tmpRoot -Force | Out-Null
    Write-Info "Đang tải gói cập nhật v$remoteVer..." 'Cyan'
    Invoke-WebRequest -Uri $zipUrl -OutFile $zipFile -TimeoutSec 30 -Headers @{ 'User-Agent' = 'ZaloAutoPhotoTool-Updater' }
    Expand-Archive -Path $zipFile -DestinationPath $extractDir -Force

    # Tự tìm thư mục chứa extension\manifest.json bên trong gói tải về từ GitHub
    $manifestHit = Get-ChildItem -Path $extractDir -Recurse -Filter 'manifest.json' | Where-Object { $_.Directory.Name -eq 'extension' } | Select-Object -First 1
    if (-not $manifestHit) {
        throw 'Gói trên GitHub không chứa thư mục extension\manifest.json'
    }
    $newRoot = $manifestHit.Directory.Parent.FullName

    # Cập nhật sạch thư mục extension và các script (GIỮ NGUYÊN 100% thư mục Profile đăng nhập Zalo của khách!)
    $dstExt = Join-Path $InstallDir 'extension'
    if (Test-Path $dstExt) { Remove-Item -Recurse -Force $dstExt }
    Copy-Item -Path (Join-Path $newRoot 'extension') -Destination $dstExt -Recurse -Force

    foreach ($f in @('version.json','launch_zalo_tool.ps1','Mo_Zalo_Auto_Tai_Anh.vbs','zalo_pc_helper.ps1','Mo_Ho_Tro_Zalo_PC.vbs','update_from_github.ps1','CAP_NHAT_GITHUB.bat','GO_CAI_DAT.bat','zalo_tool.ico','HUONG_DAN_SU_DUNG.txt')) {
        $srcF = Join-Path $newRoot $f
        if (Test-Path $srcF) {
            Copy-Item -Path $srcF -Destination (Join-Path $InstallDir $f) -Force
        }
    }

    Write-Info "[THÀNH CÔNG] Đã cập nhật lên phiên bản v$remoteVer!" 'Green'
    exit 10
} catch {
    Write-Info "[LỖI] Cập nhật thất bại: $($_.Exception.Message)" 'Red'
    exit 1
} finally {
    Remove-Item -Recurse -Force $tmpRoot -ErrorAction SilentlyContinue
}
