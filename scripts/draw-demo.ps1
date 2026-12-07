$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$scenes=Get-Content -Raw demo/render/scenes.json | ConvertFrom-Json
function Draw-Text($content, $size, $color, $x, $y, $w, $h, $bold=$false) {
  $style = if ($bold) {[Drawing.FontStyle]::Bold} else {[Drawing.FontStyle]::Regular}
  $font = [Drawing.Font]::new('Segoe UI', $size, $style, [Drawing.GraphicsUnit]::Pixel)
  $brush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($color))
  $graphics.DrawString([string]$content,$font,$brush,[Drawing.RectangleF]::new($x,$y,$w,$h))
  $brush.Dispose()
  $font.Dispose()
}
function Panel($x,$y,$width,$height) {
  $brush=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#202b24'))
  $graphics.FillRectangle($brush,$x,$y,$width,$height)
  $brush.Dispose()
}
for($i=0; $i -lt $scenes.Count; $i++){
  $scene=$scenes[$i]
  $bitmap=[Drawing.Bitmap]::new(1280,900)
  $graphics=[Drawing.Graphics]::FromImage($bitmap)
  $graphics.Clear([Drawing.ColorTranslator]::FromHtml('#111714'))
  $graphics.TextRenderingHint=[Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  Draw-Text 'Prewise Lead Desk' 57 '#f4f7f3' 46 34 1000 80 $true
  Draw-Text 'Synthetic workflow run · offline baseline v2' 22 '#a9bdb0' 49 111 900 36
  Draw-Text $scene.title 35 '#bdf391' 49 163 1160 55 $true
  Panel 48 232 565 304
  Panel 632 232 600 304
  Draw-Text $scene.leftTitle 23 '#a9bdb0' 72 251 510 38 $true
  Draw-Text $scene.left 24 '#f4f7f3' 72 298 510 217
  Draw-Text $scene.rightTitle 23 '#a9bdb0' 654 251 552 38 $true
  Draw-Text $scene.right 23 '#f4f7f3' 654 298 549 217
  Panel 48 557 1184 240
  Draw-Text $scene.bottomTitle 24 '#a9bdb0' 72 576 1130 36 $true
  Draw-Text $scene.bottom 22 '#f4f7f3' 72 626 1115 155
  Draw-Text ('Prewise AI Engineer evaluation  ·  ' + ($i+1) + ' / ' + $scenes.Count) 18 '#a9bdb0' 49 833 1160 35
  $bitmap.Save([System.IO.Path]::GetFullPath("demo/render/frame$i.png"),[Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()
}
