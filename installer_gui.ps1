# Trình Cài Đặt Giao Diện Đồ Họa — Zalo Tự Động Tải Ảnh & Video Xếp Thư Mục (Dev: Thế Long)
# Hỗ trợ cài thẳng vào Chrome đang đăng nhập sẵn Zalo Web (KHÔNG cần quét QR lại) + Cửa sổ Zalo riêng + App Zalo PC.

param(
    [string]$SrcDir = $PSScriptRoot
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$InstallDir = Join-Path $env:LOCALAPPDATA 'ZaloAutoPhotoTool'
$ExtDir = Join-Path $InstallDir 'extension'

# 1. Tự động cài cố định toàn bộ file vào %LOCALAPPDATA%\ZaloAutoPhotoTool
$srcExt = Join-Path $SrcDir 'extension'
if (-not (Test-Path (Join-Path $srcExt 'manifest.json'))) {
    [System.Windows.Forms.MessageBox]::Show(
        "Không tìm thấy thư mục 'extension'!`nVui lòng giải nén toàn bộ file ZIP trước khi chạy cài đặt.",
        'Zalo Tự Động Tải Ảnh - Lỗi',
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error
    )
    exit 1
}

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
if (Test-Path $ExtDir) { Remove-Item -Recurse -Force $ExtDir }
Copy-Item -Path $srcExt -Destination $ExtDir -Recurse -Force

$copyList = @(
    'version.json',
    'launch_zalo_tool.ps1',
    'Mo_Zalo_Auto_Tai_Anh.vbs',
    'zalo_pc_helper.ps1',
    'Mo_Ho_Tro_Zalo_PC.vbs',
    'update_from_github.ps1',
    'CAP_NHAT_GITHUB.bat',
    'GO_CAI_DAT.bat',
    'zalo_tool.ico',
    'HUONG_DAN_SU_DUNG.txt',
    'installer_gui.ps1'
)
foreach ($f in $copyList) {
    $fp = Join-Path $SrcDir $f
    if (Test-Path $fp) {
        Copy-Item -Path $fp -Destination (Join-Path $InstallDir $f) -Force
    }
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
    return 'chrome.exe'
}

function Create-DesktopShortcut([string]$name, [string]$vbsFile, [string]$desc) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut((Join-Path $desktop $name))
    $sc.TargetPath = 'wscript.exe'
    $sc.Arguments = '"' + (Join-Path $InstallDir $vbsFile) + '"'
    $sc.WorkingDirectory = $InstallDir
    $sc.IconLocation = (Join-Path $InstallDir 'zalo_tool.ico') + ',0'
    $sc.Description = $desc
    $sc.Save()
}

$appVer = '1.5.0'
try {
    $vObj = Get-Content (Join-Path $InstallDir 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($vObj.version) { $appVer = $vObj.version }
} catch {}

# ==================== GIAO DIỆN CÀI ĐẶT CHUYÊN NGHIỆP ====================
$form = New-Object System.Windows.Forms.Form
$form.Text = "Cài Đặt Zalo Tự Động Tải Ảnh & Video v$appVer"
$form.Size = New-Object System.Drawing.Size(510, 405)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.BackColor = [System.Drawing.Color]::White
$form.Font = New-Object System.Drawing.Font('Segoe UI', 9.5)

$icoPath = Join-Path $InstallDir 'zalo_tool.ico'
if (Test-Path $icoPath) {
    try { $form.Icon = New-Object System.Drawing.Icon($icoPath) } catch {}
}

# Thanh tiêu đề xanh Zalo
$pnlHead = New-Object System.Windows.Forms.Panel
$pnlHead.Dock = 'Top'
$pnlHead.Height = 76
$pnlHead.BackColor = [System.Drawing.Color]::FromArgb(0, 104, 255)
$form.Controls.Add($pnlHead)

$lblDev = New-Object System.Windows.Forms.Label
$lblDev.Text = "Người phát triển tool: Thế Long  •  Phiên bản v$appVer"
$lblDev.Location = New-Object System.Drawing.Point(18, 10)
$lblDev.Size = New-Object System.Drawing.Size(460, 18)
$lblDev.ForeColor = [System.Drawing.Color]::FromArgb(210, 232, 255)
$lblDev.Font = New-Object System.Drawing.Font('Segoe UI', 8.5)
$pnlHead.Controls.Add($lblDev)

$lblTitle = New-Object System.Windows.Forms.Label
$lblTitle.Text = 'Zalo Tự Động Tải Ảnh HD & Video Xếp Thư Mục'
$lblTitle.Location = New-Object System.Drawing.Point(18, 30)
$lblTitle.Size = New-Object System.Drawing.Size(465, 32)
$lblTitle.ForeColor = [System.Drawing.Color]::White
$lblTitle.Font = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold)
$pnlHead.Controls.Add($lblTitle)

$lblIntro = New-Object System.Windows.Forms.Label
$lblIntro.Text = "Đã sao chép sẵn bộ cài cố định vào máy! Anh/chị chọn cách sử dụng phù hợp:"
$lblIntro.Location = New-Object System.Drawing.Point(18, 88)
$lblIntro.Size = New-Object System.Drawing.Size(465, 22)
$lblIntro.ForeColor = [System.Drawing.Color]::FromArgb(30, 45, 70)
$lblIntro.Font = New-Object System.Drawing.Font('Segoe UI', 9.5, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($lblIntro)

# Nút 1: Cài trực tiếp vào Chrome ĐANG ĐĂNG NHẬP SẴN (Không cần quét QR lại!)
$btnChromeExisting = New-Object System.Windows.Forms.Button
$btnChromeExisting.Text = "⭐ DÙNG NGAY TRÊN CHROME ĐANG ĐĂNG NHẬP ZALO (Không cần quét QR lại)`n     Mở sẵn trang Tiện ích + tự copy đường dẫn — chỉ 3 click là dùng vĩnh viễn!"
$btnChromeExisting.TextAlign = 'MiddleLeft'
$btnChromeExisting.Padding = New-Object System.Windows.Forms.Padding(12, 0, 8, 0)
$btnChromeExisting.Location = New-Object System.Drawing.Point(18, 118)
$btnChromeExisting.Size = New-Object System.Drawing.Size(460, 66)
$btnChromeExisting.BackColor = [System.Drawing.Color]::FromArgb(0, 104, 255)
$btnChromeExisting.ForeColor = [System.Drawing.Color]::White
$btnChromeExisting.FlatStyle = 'Flat'
$btnChromeExisting.FlatAppearance.BorderSize = 0
$btnChromeExisting.Font = New-Object System.Drawing.Font('Segoe UI', 9.2, [System.Drawing.FontStyle]::Bold)
$btnChromeExisting.Cursor = [System.Windows.Forms.Cursors]::Hand
$form.Controls.Add($btnChromeExisting)

# Hộp hướng dẫn 3 bước (hiện khi bấm Nút 1)
$pnlGuide = New-Object System.Windows.Forms.Panel
$pnlGuide.Location = New-Object System.Drawing.Point(18, 194)
$pnlGuide.Size = New-Object System.Drawing.Size(460, 96)
$pnlGuide.BackColor = [System.Drawing.Color]::FromArgb(240, 247, 255)
$pnlGuide.BorderStyle = 'FixedSingle'
$form.Controls.Add($pnlGuide)

$lblGuide = New-Object System.Windows.Forms.Label
$lblGuide.Text = "Hướng dẫn nhanh khi cài vào Chrome đang đăng nhập sẵn (5 giây):`n1. Bật công tắc [Chế độ dành cho nhà phát triển] ở góc trên bên phải Chrome.`n2. Bấm [Tải tiện ích đã giải nén] (Load unpacked) ở góc trên bên trái.`n3. Bấm Ctrl + V để dán đường dẫn đã copy sẵn -> Enter -> Select Folder -> F5 Zalo!"
$lblGuide.Location = New-Object System.Drawing.Point(10, 8)
$lblGuide.Size = New-Object System.Drawing.Size(440, 80)
$lblGuide.ForeColor = [System.Drawing.Color]::FromArgb(15, 55, 120)
$lblGuide.Font = New-Object System.Drawing.Font('Segoe UI', 8.6)
$pnlGuide.Controls.Add($lblGuide)

# Nút 2: Mở cửa sổ Zalo riêng tự động nạp 100%
$btnStandalone = New-Object System.Windows.Forms.Button
$btnStandalone.Text = "⚡ Mở Cửa Sổ Zalo Riêng (Tự nạp 100%, quét QR 1 lần)"
$btnStandalone.Location = New-Object System.Drawing.Point(18, 302)
$btnStandalone.Size = New-Object System.Drawing.Size(270, 38)
$btnStandalone.BackColor = [System.Drawing.Color]::FromArgb(16, 185, 129)
$btnStandalone.ForeColor = [System.Drawing.Color]::White
$btnStandalone.FlatStyle = 'Flat'
$btnStandalone.FlatAppearance.BorderSize = 0
$btnStandalone.Font = New-Object System.Drawing.Font('Segoe UI', 8.8, [System.Drawing.FontStyle]::Bold)
$btnStandalone.Cursor = [System.Windows.Forms.Cursors]::Hand
$form.Controls.Add($btnStandalone)

# Nút 3: Hỗ trợ App Zalo PC
$btnPcHelper = New-Object System.Windows.Forms.Button
$btnPcHelper.Text = "💻 Hỗ Trợ App Zalo PC"
$btnPcHelper.Location = New-Object System.Drawing.Point(296, 302)
$btnPcHelper.Size = New-Object System.Drawing.Size(182, 38)
$btnPcHelper.BackColor = [System.Drawing.Color]::FromArgb(241, 245, 249)
$btnPcHelper.ForeColor = [System.Drawing.Color]::FromArgb(30, 41, 59)
$btnPcHelper.FlatStyle = 'Flat'
$btnPcHelper.Font = New-Object System.Drawing.Font('Segoe UI', 8.8, [System.Drawing.FontStyle]::Bold)
$btnPcHelper.Cursor = [System.Windows.Forms.Cursors]::Hand
$form.Controls.Add($btnPcHelper)

$btnChromeExisting.Add_Click({
    [System.Windows.Forms.Clipboard]::SetText($ExtDir)
    $browser = Find-BrowserExe
    $extPageUrl = if ($browser -like '*msedge*') { 'edge://extensions/' } else { 'chrome://extensions/' }
    Start-Process -FilePath $browser -ArgumentList $extPageUrl
    $form.TopMost = $true
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $form.Location = New-Object System.Drawing.Point(($screen.Right - $form.Width - 18), ($screen.Bottom - $form.Height - 18))
    $lblIntro.Text = "✅ Đã copy sẵn đường dẫn vào Clipboard & mở trang Tiện ích!"
    $lblIntro.ForeColor = [System.Drawing.Color]::FromArgb(5, 150, 105)
})

$btnStandalone.Add_Click({
    Create-DesktopShortcut 'Zalo Web - Tu Dong Tai Anh.lnk' 'Mo_Zalo_Auto_Tai_Anh.vbs' 'Mo Zalo Web tich hop san Tool Tu Dong Tai Anh HD & Video MP4'
    Start-Process wscript.exe -ArgumentList ('"' + (Join-Path $InstallDir 'Mo_Zalo_Auto_Tai_Anh.vbs') + '"')
    $form.Close()
})

$btnPcHelper.Add_Click({
    Create-DesktopShortcut 'Zalo PC - Ho Tro Xep Thu Muc.lnk' 'Mo_Ho_Tro_Zalo_PC.vbs' 'Thanh cong cu ho tro App Zalo PC tu tao thu muc & xep anh/video'
    Start-Process wscript.exe -ArgumentList ('"' + (Join-Path $InstallDir 'Mo_Ho_Tro_Zalo_PC.vbs') + '"')
    $form.Close()
})

[void]$form.ShowDialog()
