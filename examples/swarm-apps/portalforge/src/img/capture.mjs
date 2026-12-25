// US0291: OS screen capture command builders and full-screen capture API.
// Pure command builders for full-screen capture per OS with delay timer.

/**
 * Build the argv array for a full-screen capture command on the given platform.
 * @param {'darwin'|'win32'|'linux'} platform - Target OS platform
 * @param {number} delaySeconds - Delay before capture (0-10 seconds)
 * @returns {string[]} argv array ready for spawn
 */
export function buildFullScreenCmd(platform, delaySeconds) {
  const delay = Math.max(0, Math.min(10, Math.floor(delaySeconds)));

  switch (platform) {
    case 'darwin': {
      // macOS: screencapture -x (no sound) -T (delay) -t png - (stdout)
      return ['screencapture', '-x', '-T', String(delay), '-t', 'png', '-'];
    }
    case 'win32': {
      // Windows: PowerShell command to capture full screen to stdout
      // Using .NET Graphics.CopyFromScreen via PowerShell
      const psScript = `
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        $bitmap = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        Start-Sleep -Seconds ${delay}
        $graphics.CopyFromScreen(0, 0, 0, 0, $screen.Size)
        $bitmap.Save([Console]::OpenStandardOutput(), [System.Drawing.Imaging.ImageFormat]::Png)
        $graphics.Dispose()
        $bitmap.Dispose()
      `;
      return ['powershell', '-NoProfile', '-Command', psScript.trim()];
    }
    case 'linux': {
      // Linux: gnome-screenshot -d (delay) -f - (stdout)
      return ['gnome-screenshot', '-d', String(delay), '-f', '-'];
    }
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

export default { buildFullScreenCmd };