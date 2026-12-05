# stitaP starter for Windows PowerShell: .\start.ps1 --help
# If scripts are blocked: powershell -ExecutionPolicy Bypass -File .\start.ps1
# Checks for Node.js, then hands over to agent\scripts\start.mjs (the same logic as start.sh).
Set-Location -Path $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js is not installed. Install it, then reopen PowerShell:"
  Write-Host "  winget install OpenJS.NodeJS.LTS"
  exit 1
}
node agent\scripts\start.mjs @args
exit $LASTEXITCODE
