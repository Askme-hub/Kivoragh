# Apply official Kivora artwork to the locally generated Android project.
# Windows PowerShell 5.1; no third-party asset generator required.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$mobile = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$source = Join-Path $mobile '..\public\icon-512.png'
$res = Join-Path $mobile 'android\app\src\main\res'
$backup = Join-Path $mobile '.native-brand-backup'
if (!(Test-Path -LiteralPath $source) -or !(Test-Path -LiteralPath $res)) {
    throw 'Official icon or generated Android project not found.'
}
function Save-Original([System.IO.FileInfo]$file) {
    $relative = $file.FullName.Substring($res.Length).TrimStart('\','/')
    $target = Join-Path $backup $relative
    if (!(Test-Path -LiteralPath $target)) {
        New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $target
    }
}
$targets = @(Get-ChildItem -LiteralPath $res -File -Recurse | Where-Object {
    $_.Name -in @('ic_launcher.png','ic_launcher_round.png','ic_launcher_foreground.png','ic_launcher_background.png','splash.png')
})
if (!($targets | Where-Object Name -eq 'ic_launcher.png')) {
    throw 'Expected Capacitor launcher PNG resources not found. Inspect Android resource templates before proceeding.'
}
$logo = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $source).Path)
try {
    foreach ($file in $targets) {
        Save-Original $file
        $original = [System.Drawing.Image]::FromFile($file.FullName)
        try { $w=$original.Width; $h=$original.Height } finally { $original.Dispose() }
        $canvas = [System.Drawing.Bitmap]::new($w,$h,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $graphics = [System.Drawing.Graphics]::FromImage($canvas)
        $temp = $file.FullName + '.kivora.tmp'
        try {
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $foreground = $file.Name -eq 'ic_launcher_foreground.png'
            if ($foreground) { $graphics.Clear([System.Drawing.Color]::Transparent) }
            else { $graphics.Clear([System.Drawing.Color]::White) }
            if ($file.Name -ne 'ic_launcher_background.png') {
                $scale = if ($foreground) { 0.62 } elseif ($file.Name -eq 'splash.png') { 0.30 } else { 1.0 }
                $size = [Math]::Min($w,$h)*$scale
                $ratio = [Math]::Min($size/$logo.Width,$size/$logo.Height)
                $dw = [int][Math]::Round($logo.Width*$ratio)
                $dh = [int][Math]::Round($logo.Height*$ratio)
                $rect = [System.Drawing.Rectangle]::new([int](($w-$dw)/2),[int](($h-$dh)/2),$dw,$dh)
                $graphics.DrawImage($logo,$rect)
            }
            $canvas.Save($temp,[System.Drawing.Imaging.ImageFormat]::Png)
        } finally { $graphics.Dispose(); $canvas.Dispose() }
        Move-Item -LiteralPath $temp -Destination $file.FullName -Force
        Write-Host "Updated $($file.Directory.Name)/$($file.Name)"
    }
    # Preserve the template's themes and change only known splash/icon items.
    foreach ($file in @(Get-ChildItem -LiteralPath $res -Recurse -File -Filter '*.xml' | Where-Object { $_.Directory.Name -like 'values*' })) {
        [xml]$xml = Get-Content -LiteralPath $file.FullName -Raw
        $changed = $false
        foreach ($node in @($xml.SelectNodes("//color[@name='ic_launcher_background'] | //item[@name='windowSplashScreenBackground']"))) {
            $node.InnerText = '#FFFFFF'
            $changed=$true
        }
        foreach ($node in @($xml.SelectNodes("//item[@name='windowSplashScreenAnimatedIcon']"))) {
            $node.InnerText = '@mipmap/ic_launcher'
            $changed=$true
        }
        if ($changed) {
            Save-Original $file
            $xml.Save($file.FullName)
            Write-Host "Updated $($file.Directory.Name)/$($file.Name)"
        }
    }
} finally { $logo.Dispose() }
Write-Host 'Brand resources updated. Rebuild and verify launcher/splash on the physical phone.'
Write-Host 'Original resources are backed up locally in mobile\.native-brand-backup.'
