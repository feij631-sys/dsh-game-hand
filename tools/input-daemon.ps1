# 常驻输入守护进程：启动一次，之后一直从 stdin 读命令。
#   move X Y        → 移动鼠标
#   click X Y [r]   → 移到 (X,Y) 并点击（r=right 为右键）
#   drag X1 Y1 X2 Y2 [r] → 拖拽
#   wheel N         → 滚轮（正上负下）
#   key VK [holdMs] → 按键
#   quit            → 退出
# 每条命令执行完回一行 ok/err:...，Node 端靠这一行判断完成。
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class DshDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[DshDpi]::SetProcessDPIAware() | Out-Null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class GHD {
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] i, int s);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  public static void Key(ushort vk, bool up) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.dwFlags = up ? 0x0002u : 0u;
    INPUT[] a = new INPUT[] { i }; SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Mouse(uint f, int d) {
    INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = f; i.u.mi.mouseData = (uint)d;
    INPUT[] a = new INPUT[] { i }; SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void Click(int right) {
    Mouse(right == 1 ? 0x0008u : 0x0002u, 0);
    Mouse(right == 1 ? 0x0010u : 0x0004u, 0);
  }
}
'@
$out = [Console]::Out
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line -eq '' ) { continue }
  if ($line -eq 'quit') { $out.WriteLine('bye'); break }
  try {
    $p = $line -split '\s+'
    switch ($p[0]) {
      'move'  { [GHD]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null }
      'click' {
        [GHD]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null
        $r = if ($p[3] -eq 'r') { 1 } else { 0 }
        [GHD]::Click($r)
      }
      'drag'  {
        [GHD]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null
        $r = if ($p[5] -eq 'r') { 1 } else { 0 }
        [GHD]::Mouse($([uint32]$(if ($r -eq 1) { 0x0008 } else { 0x0002 })), 0)
        Start-Sleep -Milliseconds 30
        [GHD]::SetCursorPos([int]$p[3], [int]$p[4]) | Out-Null
        Start-Sleep -Milliseconds 30
        [GHD]::Mouse($([uint32]$(if ($r -eq 1) { 0x0010 } else { 0x0004 })), 0)
      }
      'wheel' { [GHD]::Mouse([uint32]0x0800, [int]$p[1]) }
      'key'   {
        $hold = if ($p[2]) { [int]$p[2] } else { 40 }
        [GHD]::Key([uint16]$p[1], $false); Start-Sleep -Milliseconds $hold; [GHD]::Key([uint16]$p[1], $true)
      }
      default { $out.WriteLine('err:unknown'); $out.Flush(); continue }
    }
    $out.WriteLine('ok')
    $out.Flush()
  } catch {
    $out.WriteLine('err:' + $_.Exception.Message)
    $out.Flush()
  }
}
