# 控制提示框：全屏蓝色描边 + 左上角标签「DeepSeek Harness 正在使用你的电脑」
# 点击穿透、置顶、不抢焦点。
# 用法：powershell -NoProfile -File control-frame.ps1 -Seconds 0     # 常驻，直到进程被杀
#       powershell -NoProfile -File control-frame.ps1 -Seconds 3     # 显示 3 秒自动关
param([int]$Seconds = 0)

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class CFNative {
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtr")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
  [DllImport("user32.dll", EntryPoint="SetWindowLongPtr")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int i, IntPtr v);
  [DllImport("user32.dll", EntryPoint="SetWindowLong")]   public static extern int SetWindowLong(IntPtr h, int i, int v);
}
'@

$GWL_EXSTYLE = -20
$WS_EX_LAYERED = 0x80000
$WS_EX_TRANSPARENT = 0x20
$WS_EX_TOOLWINDOW = 0x80
$WS_EX_NOACTIVATE = 0x08000000

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.ShowInTaskbar = $false
$form.TopMost = $true
$form.StartPosition = 'Manual'
$form.Bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$key = [System.Drawing.Color]::FromArgb(10, 14, 20)
$form.BackColor = $key
$form.TransparencyKey = $key

$form.Add_Paint({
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

$form.Add_Shown({
  param($s, $e)
  $h = $s.Handle
  $ex = [CFNative]::GetWindowLongPtr($h, $GWL_EXSTYLE).ToInt64()
  $new = $ex -bor $WS_EX_LAYERED -bor $WS_EX_TRANSPARENT -bor $WS_EX_TOOLWINDOW -bor $WS_EX_NOACTIVATE
  [CFNative]::SetWindowLongPtr($h, $GWL_EXSTYLE, [IntPtr]$new) | Out-Null
})

if ($Seconds -gt 0) {
  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = $Seconds * 1000
  $timer.Add_Tick({ $timer.Stop(); $form.Close() })
  $timer.Start()
}

[void]$form.ShowDialog()
