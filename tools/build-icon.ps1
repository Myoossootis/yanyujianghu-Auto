param([Parameter(Mandatory = $true)][string]$IconPath)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName WindowsBase, PresentationCore

# The source uses only filled paths and one diagonal gradient. SVG and WPF
# share this path syntax. Draw each size directly from the vector artwork.
$svg = [xml](Get-Content -LiteralPath (Join-Path $PSScriptRoot 'yanyu.svg') -Encoding UTF8 -Raw)
$rootElement = $svg.DocumentElement
if ($rootElement.GetAttribute('viewBox') -ne '0 0 256 256') { throw 'Unexpected icon viewBox.' }
$lake = [Windows.Media.LinearGradientBrush]::new()
$lake.StartPoint = [Windows.Point]::new(0, 0)
$lake.EndPoint = [Windows.Point]::new(1, 1)
foreach ($stop in $rootElement.GetElementsByTagName('stop')) {
  $color = [Windows.Media.ColorConverter]::ConvertFromString($stop.GetAttribute('stop-color'))
  $offset = [double]::Parse($stop.GetAttribute('offset'), [Globalization.CultureInfo]::InvariantCulture)
  $lake.GradientStops.Add([Windows.Media.GradientStop]::new($color, $offset))
}
$drawing = [Windows.Media.DrawingGroup]::new()
$context = $drawing.Open()
try {
  foreach ($shape in $rootElement.GetElementsByTagName('path')) {
    $fill = $shape.GetAttribute('fill')
    $brush = $lake
    if ($fill -ne 'url(#lake)') {
      $brush = [Windows.Media.SolidColorBrush]::new([Windows.Media.ColorConverter]::ConvertFromString($fill))
    }
    $context.DrawGeometry($brush, $null, [Windows.Media.Geometry]::Parse($shape.GetAttribute('d')))
  }
} finally {
  $context.Close()
}
$drawing.Freeze()

$sizes = 16, 20, 24, 32, 40, 48, 64, 96, 128, 256
$images = @{}
foreach ($size in $sizes) {
  $visual = [Windows.Media.DrawingVisual]::new()
  $context = $visual.RenderOpen()
  try {
    $context.PushTransform([Windows.Media.ScaleTransform]::new(($size / 256), ($size / 256)))
    $context.DrawDrawing($drawing)
    $context.Pop()
  } finally {
    $context.Close()
  }
  $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new($size, $size, 96, 96, [Windows.Media.PixelFormats]::Pbgra32)
  $bitmap.Render($visual)
  $png = [Windows.Media.Imaging.PngBitmapEncoder]::new()
  $png.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
  $stream = [IO.MemoryStream]::new()
  try {
    $png.Save($stream)
    $images[$size] = $stream.ToArray()
  } finally {
    $stream.Dispose()
  }
}

# ICONDIR followed by one ICONDIRENTRY per PNG. A zero dimension means 256.
$buffer = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($buffer)
try {
  $writer.Write([uint16]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  foreach ($size in $sizes) {
    $writer.Write([byte]($size % 256))
    $writer.Write([byte]($size % 256))
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$images[$size].Length)
    $writer.Write([uint32]$offset)
    $offset += $images[$size].Length
  }
  foreach ($size in $sizes) { $writer.Write([byte[]]$images[$size]) }
  $writer.Flush()
  [IO.File]::WriteAllBytes($IconPath, $buffer.ToArray())
} finally {
  $writer.Dispose()
  $buffer.Dispose()
}
