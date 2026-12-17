# Creates a "Zaiq" shortcut on the current user's desktop.
# Prefers the packaged build (release/win-unpacked/Zaiq.exe), otherwise the dev Electron build.
# Run: powershell -ExecutionPolicy Bypass -File tools/create-shortcut.ps1
param(
  [string]$Name = "Zaiq"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$icon = Join-Path $root "assets\icon.ico"
$packaged = Join-Path $root "release\win-unpacked\Zaiq.exe"
$electron = Join-Path $root "node_modules\electron\dist\electron.exe"
$mainScript = Join-Path $root "dist\electron\electron\main.js"

if (Test-Path -LiteralPath $packaged) {
  $target = $packaged
  $arguments = ""
  $workdir = Split-Path -Parent $packaged
  $mode = "packaged"
} elseif ((Test-Path -LiteralPath $electron) -and (Test-Path -LiteralPath $mainScript)) {
  $target = $electron
  $arguments = "`"$mainScript`""
  $workdir = $root
  $mode = "dev"
} else {
  throw "Не найден исполняемый файл. Соберите приложение (npm run build) или пакет (npm run package)."
}

if ($mode -eq "packaged") {
  $packagedIcon = Join-Path $workdir "Zaiq.ico"
  if (Test-Path -LiteralPath $packagedIcon) {
    $icon = $packagedIcon
  }
}

if (-not (Test-Path -LiteralPath $icon)) {
  throw "Не найдена иконка: $icon. Сначала выполните tools/make-icons.ps1."
}

$desktop = [Environment]::GetFolderPath("Desktop")
if ([string]::IsNullOrWhiteSpace($desktop)) {
  $desktop = Join-Path $env:USERPROFILE "Desktop"
}
$shortcutPath = Join-Path $desktop "$Name.lnk"

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $target
$shortcut.Arguments = $arguments
$shortcut.WorkingDirectory = $workdir
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = "Zaiq — менеджер сетевых профилей"
$shortcut.WindowStyle = 1
$shortcut.Save()

if (-not (Test-Path -LiteralPath $shortcutPath)) {
  throw "Не удалось создать ярлык: $shortcutPath"
}

Write-Output "Режим: $mode"
Write-Output "Ярлык: $shortcutPath"
Write-Output "Цель:   $target $arguments"
Write-Output "Иконка: $icon"
