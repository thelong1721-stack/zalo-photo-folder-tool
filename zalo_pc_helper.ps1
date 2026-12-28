# Thanh Công Cụ Hỗ Trợ App Zalo PC (Zalo.exe) — Tự Tạo Thư Mục & Xếp Ảnh/Video Tự Động
# Chạy bằng PowerShell + .NET WinForms có sẵn trên mọi máy Windows 10/11 (không cần cài Python, không can thiệp Zalo.exe).

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

[System.Windows.Forms.Application]::EnableVisualStyles()

$script:ConfigPath = Join-Path $env:LOCALAPPDATA 'ZaloAutoPhotoTool\pc_helper_config.json'
$script:DefaultWatchDirs = @(
    (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Zalo Received Files'),
    (Join-Path $env:USERPROFILE 'Downloads')
)
$script:TargetRoot = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Anh_Zalo_PC'
$script:WatchDir = $script:DefaultWatchDirs[0]
if (-not (Test-Path $script:WatchDir)) {
    $script:WatchDir = $script:DefaultWatchDirs[1]
}
$script:AutoClipEnabled = $true
$script:LastClipText = ''
$script:KnownFiles = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
$script:MovedCount = 0
$script:ThemeIndex = 0
$script:Themes = @(
    @{ Name = 'Sáng'; Bg = [System.Drawing.Color]::White; Text = [System.Drawing.Color]::FromArgb(23,43,77); Sub = [System.Drawing.Color]::FromArgb(95,110,130); Accent = [System.Drawing.Color]::FromArgb(0,104,255); StatusBg = [System.Drawing.Color]::FromArgb(238,245,255); InputBg = [System.Drawing.Color]::White },
    @{ Name = 'Tối'; Bg = [System.Drawing.Color]::FromArgb(22,27,34); Text = [System.Drawing.Color]::FromArgb(230,237,243); Sub = [System.Drawing.Color]::FromArgb(145,152,161); Accent = [System.Drawing.Color]::FromArgb(88,166,255); StatusBg = [System.Drawing.Color]::FromArgb(30,41,59); InputBg = [System.Drawing.Color]::FromArgb(13,17,23) },
    @{ Name = 'Ngọc'; Bg = [System.Drawing.Color]::FromArgb(242,251,247); Text = [System.Drawing.Color]::FromArgb(6,78,59); Sub = [System.Drawing.Color]::FromArgb(75,114,101); Accent = [System.Drawing.Color]::FromArgb(5,150,105); StatusBg = [System.Drawing.Color]::FromArgb(209,250,229); InputBg = [System.Drawing.Color]::White },
    @{ Name = 'Tím'; Bg = [System.Drawing.Color]::FromArgb(248,246,255); Text = [System.Drawing.Color]::FromArgb(46,16,101); Sub = [System.Drawing.Color]::FromArgb(107,91,149); Accent = [System.Drawing.Color]::FromArgb(124,58,237); StatusBg = [System.Drawing.Color]::FromArgb(237,233,254); InputBg = [System.Drawing.Color]::White }
)

if (Test-Path $script:ConfigPath) {
    try {
        $cfg = Get-Content $script:ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($cfg.TargetRoot) { $script:TargetRoot = $cfg.TargetRoot }
        if ($cfg.WatchDir -and (Test-Path $cfg.WatchDir)) { $script:WatchDir = $cfg.WatchDir }
        if ($null -ne $cfg.ThemeIndex) { $script:ThemeIndex = [int]$cfg.ThemeIndex % $script:Themes.Count }
    } catch {}
}

function Save-Config {
    try {
        $dir = Split-Path $script:ConfigPath -Parent
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        @{ TargetRoot = $script:TargetRoot; WatchDir = $script:WatchDir; ThemeIndex = $script:ThemeIndex } | ConvertTo-Json | Set-Content -Path $script:ConfigPath -Encoding UTF8
    } catch {}
}

function Sanitize-FolderName([string]$raw) {
    if ([string]::IsNullOrWhiteSpace($raw)) { return '' }
    $firstLine = ($raw -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' } | Select-Object -First 1)
    if (-not $firstLine) { return '' }
    # Bỏ qua nếu copy phải đường dẫn file/URL dài hoặc cả đoạn văn quá dài
    if ($firstLine -match '^(https?://|[A-Za-z]:\\)' -or $firstLine.Length -gt 85) { return '' }
    $clean = $firstLine -replace '[/\\]+', '-'
    $clean = $clean -replace '[:*?"<>|\x00-\x1f]+', ' - '
    $clean = ($clean -replace '\s+', ' ').Trim().TrimEnd('.', ' ')
    if ($clean -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$') { $clean = "${clean}_folder" }
    return $clean
}

function Seed-KnownFiles {
    $script:KnownFiles.Clear()
    $watchList = @($script:WatchDir)
    $dlDir = Join-Path $env:USERPROFILE 'Downloads'
    if ($watchList -notcontains $dlDir) { $watchList += $dlDir }
    foreach ($wd in $watchList) {
        if (Test-Path $wd) {
            Get-ChildItem -LiteralPath $wd -File -ErrorAction SilentlyContinue | ForEach-Object {
                [void]$script:KnownFiles.Add($_.FullName)
            }
        }
    }
}

Seed-KnownFiles

# ==================== GIAO DIỆN NỔI NHỎ GỌN (ALWAYS ON TOP) ====================
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Zalo PC - Tự Xếp Thư Mục (Dev: Thế Long)'
$form.Size = New-Object System.Drawing.Size(375, 312)
$form.StartPosition = 'Manual'
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Location = New-Object System.Drawing.Point(($screen.Right - 390), ($screen.Top + 70))
$form.FormBorderStyle = 'FixedToolWindow'
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::White
$form.Font = New-Object System.Drawing.Font('Segoe UI', 9)

$icoPath = Join-Path $PSScriptRoot 'zalo_tool.ico'
if (Test-Path $icoPath) {
    try { $form.Icon = New-Object System.Drawing.Icon($icoPath) } catch {}
}

$lblDev = New-Object System.Windows.Forms.Label
$lblDev.Text = 'Người phát triển tool: Thế Long'
$lblDev.Location = New-Object System.Drawing.Point(12, 6)
$lblDev.Size = New-Object System.Drawing.Size(345, 16)
$lblDev.ForeColor = [System.Drawing.Color]::FromArgb(95, 110, 130)
$lblDev.Font = New-Object System.Drawing.Font('Segoe UI', 7.8, [System.Drawing.FontStyle]::Italic)
$form.Controls.Add($lblDev)

$lblHeader = New-Object System.Windows.Forms.Label
$lblHeader.Text = 'App Zalo PC: Copy tên dưới ảnh (Ctrl+C) → Bấm Tải ảnh/video'
$lblHeader.Location = New-Object System.Drawing.Point(12, 23)
$lblHeader.Size = New-Object System.Drawing.Size(345, 20)
$lblHeader.ForeColor = [System.Drawing.Color]::FromArgb(0, 104, 255)
$lblHeader.Font = New-Object System.Drawing.Font('Segoe UI', 8.5, [System.Drawing.FontStyle]::Bold)
$form.Controls.Add($lblHeader)

$lblFolder = New-Object System.Windows.Forms.Label
$lblFolder.Text = 'Tên thư mục đang chờ nhận ảnh/video:'
$lblFolder.Location = New-Object System.Drawing.Point(12, 36)
$lblFolder.Size = New-Object System.Drawing.Size(250, 18)
$form.Controls.Add($lblFolder)

$txtFolder = New-Object System.Windows.Forms.TextBox
$txtFolder.Location = New-Object System.Drawing.Point(12, 57)
$txtFolder.Size = New-Object System.Drawing.Size(265, 26)
$txtFolder.Font = New-Object System.Drawing.Font('Segoe UI', 10.5, [System.Drawing.FontStyle]::Bold)
$txtFolder.Text = ''
$form.Controls.Add($txtFolder)

$btnClear = New-Object System.Windows.Forms.Button
$btnClear.Text = 'Xóa tên'
$btnClear.Location = New-Object System.Drawing.Point(283, 56)
$btnClear.Size = New-Object System.Drawing.Size(68, 27)
$btnClear.Add_Click({ $txtFolder.Text = ''; $txtFolder.Focus() })
$form.Controls.Add($btnClear)

$chkClip = New-Object System.Windows.Forms.CheckBox
$chkClip.Text = 'Tự lấy tên khi bấm Ctrl+C trên App Zalo PC'
$chkClip.Location = New-Object System.Drawing.Point(12, 89)
$chkClip.Size = New-Object System.Drawing.Size(335, 22)
$chkClip.Checked = $true
$chkClip.Add_CheckedChanged({ $script:AutoClipEnabled = $chkClip.Checked })
$form.Controls.Add($chkClip)

$lblOut = New-Object System.Windows.Forms.Label
$lblOut.Text = "Lưu vào: $($script:TargetRoot)"
$lblOut.Location = New-Object System.Drawing.Point(12, 118)
$lblOut.Size = New-Object System.Drawing.Size(255, 20)
$lblOut.ForeColor = [System.Drawing.Color]::FromArgb(40, 60, 90)
$form.Controls.Add($lblOut)

$btnPickOut = New-Object System.Windows.Forms.Button
$btnPickOut.Text = 'Đổi nơi lưu'
$btnPickOut.Location = New-Object System.Drawing.Point(271, 114)
$btnPickOut.Size = New-Object System.Drawing.Size(80, 25)
$btnPickOut.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = 'Chọn thư mục gốc để tự tạo thư mục ảnh & video Zalo PC'
    if (Test-Path $script:TargetRoot) { $dlg.SelectedPath = $script:TargetRoot }
    if ($dlg.ShowDialog() -eq 'OK') {
        $script:TargetRoot = $dlg.SelectedPath
        $lblOut.Text = "Lưu vào: $($script:TargetRoot)"
        Save-Config
    }
})
$form.Controls.Add($btnPickOut)

$lblWatch = New-Object System.Windows.Forms.Label
$lblWatch.Text = "Theo dõi: $($script:WatchDir) + Downloads"
$lblWatch.Location = New-Object System.Drawing.Point(12, 146)
$lblWatch.Size = New-Object System.Drawing.Size(255, 20)
$lblWatch.ForeColor = [System.Drawing.Color]::Gray
$form.Controls.Add($lblWatch)

$btnPickWatch = New-Object System.Windows.Forms.Button
$btnPickWatch.Text = 'Thư mục tải'
$btnPickWatch.Location = New-Object System.Drawing.Point(271, 142)
$btnPickWatch.Size = New-Object System.Drawing.Size(80, 25)
$btnPickWatch.Add_Click({
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = 'Chọn thư mục mà App Zalo PC đang tải ảnh/video về'
    if (Test-Path $script:WatchDir) { $dlg.SelectedPath = $script:WatchDir }
    if ($dlg.ShowDialog() -eq 'OK') {
        $script:WatchDir = $dlg.SelectedPath
        $lblWatch.Text = "Theo dõi: $($script:WatchDir) + Downloads"
        Seed-KnownFiles
        Save-Config
    }
})
$form.Controls.Add($btnPickWatch)

$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Text = 'Sẵn sàng! Hãy Copy tên mã trên Zalo PC rồi bấm Tải ảnh/video.'
$lblStatus.Location = New-Object System.Drawing.Point(12, 178)
$lblStatus.Size = New-Object System.Drawing.Size(340, 38)
$lblStatus.BackColor = [System.Drawing.Color]::FromArgb(238, 245, 255)
$lblStatus.ForeColor = [System.Drawing.Color]::FromArgb(0, 70, 176)
$lblStatus.Padding = New-Object System.Windows.Forms.Padding(6, 5, 6, 5)
$form.Controls.Add($lblStatus)

$btnOpenOut = New-Object System.Windows.Forms.Button
$btnOpenOut.Text = 'Mở thư mục lưu'
$btnOpenOut.Location = New-Object System.Drawing.Point(12, 224)
$btnOpenOut.Size = New-Object System.Drawing.Size(112, 28)
$btnOpenOut.Add_Click({
    if (-not (Test-Path $script:TargetRoot)) { New-Item -ItemType Directory -Path $script:TargetRoot -Force | Out-Null }
    Start-Process explorer.exe -ArgumentList "`"$($script:TargetRoot)`""
})
$form.Controls.Add($btnOpenOut)

$btnOpenZalo = New-Object System.Windows.Forms.Button
$btnOpenZalo.Text = 'Mở Zalo PC'
$btnOpenZalo.Location = New-Object System.Drawing.Point(129, 224)
$btnOpenZalo.Size = New-Object System.Drawing.Size(102, 28)
$btnOpenZalo.Add_Click({
    $zaloExe = Join-Path $env:LOCALAPPDATA 'Programs\Zalo\Zalo.exe'
    if (Test-Path $zaloExe) { Start-Process $zaloExe }
    else { [System.Windows.Forms.MessageBox]::Show('Chưa thấy App Zalo PC cài tại máy này.', 'Thông báo') }
})
$form.Controls.Add($btnOpenZalo)

$btnTheme = New-Object System.Windows.Forms.Button
$btnTheme.Text = 'Giao diện: Sáng'
$btnTheme.Location = New-Object System.Drawing.Point(236, 224)
$btnTheme.Size = New-Object System.Drawing.Size(115, 28)
$form.Controls.Add($btnTheme)

function Apply-PcTheme {
    $t = $script:Themes[$script:ThemeIndex]
    $form.BackColor = $t.Bg
    $lblDev.ForeColor = $t.Sub
    $lblHeader.ForeColor = $t.Accent
    $lblFolder.ForeColor = $t.Text
    $chkClip.ForeColor = $t.Text
    $lblOut.ForeColor = $t.Text
    $lblWatch.ForeColor = $t.Sub
    $txtFolder.BackColor = $t.InputBg
    $txtFolder.ForeColor = $t.Text
    $lblStatus.BackColor = $t.StatusBg
    $lblStatus.ForeColor = $t.Accent
    $btnTheme.Text = "Giao diện: $($t.Name)"
}

$btnTheme.Add_Click({
    $script:ThemeIndex = ($script:ThemeIndex + 1) % $script:Themes.Count
    Apply-PcTheme
    Save-Config
})
Apply-PcTheme

# ==================== BỘ THEO DÕI CLIPBOARD & FILE MỚI TẢI TỪ ZALO PC ====================
$mediaExts = @('.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.webm', '.avi', '.mkv')

function Move-NewMediaToTargetFolder([System.IO.FileInfo]$fileInfo, [string]$folderName) {
    if (-not (Test-Path $script:TargetRoot)) {
        New-Item -ItemType Directory -Path $script:TargetRoot -Force | Out-Null
    }
    $subDir = Join-Path $script:TargetRoot $folderName
    if (-not (Test-Path $subDir)) {
        New-Item -ItemType Directory -Path $subDir -Force | Out-Null
    }

    $ext = $fileInfo.Extension.ToLower()
    $isVid = @('.mp4', '.mov', '.webm', '.avi', '.mkv') -contains $ext
    $seq = 1
    $destPath = ''
    while ($seq -lt 9999) {
        $num = $seq.ToString('D2')
        $name = if ($isVid) { "${folderName}_video_${num}${ext}" } else { "${folderName}_${num}${ext}" }
        $candidate = Join-Path $subDir $name
        if (-not (Test-Path $candidate)) {
            $destPath = $candidate
            break
        }
        $seq++
    }
    if (-not $destPath) { return $false }

    # Kiểm tra file đã ghi xong (không còn bị khóa bởi Zalo PC)
    try {
        $fs = [System.IO.File]::Open($fileInfo.FullName, 'Open', 'ReadWrite', 'None')
        $fs.Close()
    } catch {
        return $false
    }

    try {
        Move-Item -LiteralPath $fileInfo.FullName -Destination $destPath -Force
        return $true
    } catch {
        return $false
    }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 650
$timer.Add_Tick({
    # 1. Tự cập nhật tên thư mục khi người dùng Ctrl+C mã hàng trên App Zalo PC
    if ($script:AutoClipEnabled) {
        try {
            if ([System.Windows.Forms.Clipboard]::ContainsText()) {
                $clip = [System.Windows.Forms.Clipboard]::GetText()
                if ($clip -and $clip -ne $script:LastClipText) {
                    $script:LastClipText = $clip
                    $clean = Sanitize-FolderName $clip
                    if ($clean) {
                        $txtFolder.Text = $clean
                        $lblStatus.Text = "Đã nhận tên thư mục: [$clean] — Hãy bấm Tải ảnh/video trên Zalo PC!"
                    }
                }
            }
        } catch {}
    }

    # 2. Quét file ảnh/video mới vừa tải xuống trong Zalo Received Files & Downloads
    $folderName = Sanitize-FolderName $txtFolder.Text
    if (-not $folderName) { return }

    $watchList = @($script:WatchDir)
    $dlDir = Join-Path $env:USERPROFILE 'Downloads'
    if ($watchList -notcontains $dlDir) { $watchList += $dlDir }

    foreach ($wd in $watchList) {
        if (-not (Test-Path $wd)) { continue }
        $files = Get-ChildItem -LiteralPath $wd -File -ErrorAction SilentlyContinue
        foreach ($f in $files) {
            if ($script:KnownFiles.Contains($f.FullName)) { continue }
            $ext = $f.Extension.ToLower()
            if ($mediaExts -notcontains $ext) {
                [void]$script:KnownFiles.Add($f.FullName)
                continue
            }
            if ($f.Length -lt 1024) { continue }
            $ok = Move-NewMediaToTargetFolder $f $folderName
            if ($ok) {
                $script:MovedCount++
                $lblStatus.Text = "Đã xếp $($script:MovedCount) file vào thư mục: [$folderName]"
            }
        }
    }
})
$timer.Start()

$form.Add_FormClosed({ $timer.Stop(); $timer.Dispose() })
[void]$form.ShowDialog()
