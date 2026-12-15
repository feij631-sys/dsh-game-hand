# 大肥鱼接管按钮：屏幕右侧一个小框，点一下 → 全屏蓝框出现；再点 → 收起。
# 用 WinForms：一个常驻小按钮（可点）+ 一个全屏蓝边（点击穿透）。
# 用法：powershell -NoProfile -File control-toggle.ps1      （常驻，直到进程被杀）

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class CTNative {
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtr")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint="SetWindowLongPtr")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
}
'@

$GWL_EXSTYLE = -20
$WS_EX_LAYERED = 0x80000
$WS_EX_TRANSPARENT = 0x20
$WS_EX_TOOLWINDOW = 0x80

$key = [System.Drawing.Color]::FromArgb(10, 14, 20)

# ---------- 全屏蓝框（点击穿透） ----------
$frame = New-Object System.Windows.Forms.Form
$frame.FormBorderStyle = 'None'
$frame.ShowInTaskbar = $false
$frame.TopMost = $true
$frame.StartPosition = 'Manual'
$frame.Bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$frame.BackColor = $key
$frame.TransparencyKey = $key
$frame.Visible = $false

$frame.Add_Paint({
  param($s, $e)
  $g = $e.Graphics
  $blue = [System.Drawing.Color]::FromArgb(40, 140, 255)
  $pen = New-Object System.Drawing.Pen $blue, 6
  $g.DrawRectangle($pen, 3, 3, $s.Width - 6, $s.Height - 6)
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(240, 8, 16, 32))
  $g.FillRectangle($bg, 6, 6, 440, 48)
  $pen2 = New-Object System.Drawing.Pen $blue, 2
  $g.DrawRectangle($pen2, 6, 6, 440, 48)
  $f = New-Object System.Drawing.Font("Microsoft YaHei", 17, [System.Drawing.FontStyle]::Bold)
  $brush = New-Object System.Drawing.SolidBrush $blue
  $g.DrawString("DeepSeek Harness 正在使用你的电脑", $f, $brush, 18, 15)
})

$frame.Add_Shown({
  param($s, $e)
  $h = $s.Handle
  $ex = [CTNative]::GetWindowLongPtr($h, $GWL_EXSTYLE).ToInt64()
  $new = $ex -bor $WS_EX_LAYERED -bor $WS_EX_TRANSPARENT -bor $WS_EX_TOOLWINDOW
  [CTNative]::SetWindowLongPtr($h, $GWL_EXSTYLE, [IntPtr]$new) | Out-Null
})

# ---------- 小按钮 ----------
$btn = New-Object System.Windows.Forms.Form
$btn.FormBorderStyle = 'None'
$btn.ShowInTaskbar = $false
$btn.TopMost = $true
$btn.StartPosition = 'Manual'
$btn.Size = New-Object System.Drawing.Size(300, 56)
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$btn.Location = New-Object System.Drawing.Point(($wa.X + $wa.Width - 320), ($wa.Y + $wa.Height - 120))
$btn.BackColor = [System.Drawing.Color]::FromArgb(10, 24, 48)
$btn.Cursor = [System.Windows.Forms.Cursors]::Hand

$btn.Tag = $false

$btn.Add_Paint({
  param($s, $e)
  $g = $e.Graphics
  $blue = [System.Drawing.Color]::FromArgb(40, 140, 255)
  $pen = New-Object System.Drawing.Pen $blue, 3
  $g.DrawRectangle($pen, 1, 1, $s.Width - 3, $s.Height - 3)
  $f = New-Object System.Drawing.Font("Microsoft YaHei", 15, [System.Drawing.FontStyle]::Bold)
  $brush = New-Object System.Drawing.SolidBrush $blue
  $text = if ($s.Tag) { "大肥鱼正在用，点这里收起" } else { "让大肥鱼接管你的电脑" }
  $g.DrawString($text, $f, $brush, 14, 14)
})

$btn.Add_Click({
  $btn.Tag = -not $btn.Tag; $on = [bool]$btn.Tag
  if ($on) { $frame.Show() } else { $frame.Hide() }
  $btn.Invalidate()
})

# 鼠标悬停变色提示可点
$btn.Add_MouseEnter({ $btn.BackColor = [System.Drawing.Color]::FromArgb(20, 40, 80) })
$btn.Add_MouseLeave({ $btn.BackColor = [System.Drawing.Color]::FromArgb(10, 24, 48) })


# 每秒把自己重新顶到最前面（DSH 窗口也是置顶的，会被盖住）
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class TopMostKeep {
  [DllImport("user32.dll", SetLastError=true)] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
}
"@
$topTimer = New-Object System.Windows.Forms.Timer
$topTimer.Interval = 1000
$topTimer.Add_Tick({
  $h = $btn.Handle
  [TopMostKeep]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010) | Out-Null
})
$topTimer.Start()
[System.Windows.Forms.Application]::Run()
