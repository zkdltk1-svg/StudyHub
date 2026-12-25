param(
    [Parameter(Mandatory = $true)]
    [string]$InputJson,

    [Parameter(Mandatory = $true)]
    [string]$OutputJson
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapPixelFormat, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapAlphaMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.ExifOrientationMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.ColorManagementMode, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$script:AsTaskGeneric = (
    [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object {
        $_.Name -eq 'AsTask' -and
        $_.IsGenericMethodDefinition -and
        $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    }
)[0]

if ($null -eq $script:AsTaskGeneric) {
    throw "Could not locate WindowsRuntimeSystemExtensions.AsTask<T>."
}

function Invoke-WinRtAsync {
    param(
        [Parameter(Mandatory = $true)]
        $AsyncOp,

        [Parameter(Mandatory = $true)]
        [Type]$ResultType
    )

    $asTask = $script:AsTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($AsyncOp))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}

function Initialize-OcrEngine {
    $engine = $null
    try {
        $koLang = [Windows.Globalization.Language]::new('ko')
        if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($koLang)) {
            $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($koLang)
        }
    } catch {
        $engine = $null
    }

    if ($null -eq $engine) {
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    }

    if ($null -eq $engine) {
        throw "Failed to initialize Windows.Media.Ocr.OcrEngine (no supported OCR language available)."
    }

    return $engine
}

function Invoke-ImageOcr {
    param(
        [Parameter(Mandatory = $true)]
        [string]$ImagePath,

        [Parameter(Mandatory = $true)]
        $OcrEngine
    )

    if (-not [System.IO.File]::Exists($ImagePath)) {
        return [ordered]@{
            text  = ''
            lines = @()
            error = "File not found: $ImagePath"
        }
    }

    $stream = $null
    $bitmap = $null
    try {
        $fullPath = [System.IO.Path]::GetFullPath($ImagePath)
        $storageFile = Invoke-WinRtAsync `
            -AsyncOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($fullPath)) `
            -ResultType ([Windows.Storage.StorageFile])

        $stream = Invoke-WinRtAsync `
            -AsyncOp ($storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) `
            -ResultType ([Windows.Storage.Streams.IRandomAccessStream])

        $decoder = Invoke-WinRtAsync `
            -AsyncOp ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) `
            -ResultType ([Windows.Graphics.Imaging.BitmapDecoder])

        $maxDim = [uint32][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
        $pixelW = [uint32]$decoder.PixelWidth
        $pixelH = [uint32]$decoder.PixelHeight

        if ($maxDim -gt 0 -and ($pixelW -gt $maxDim -or $pixelH -gt $maxDim)) {
            $scale = [Math]::Min([double]$maxDim / [double]$pixelW, [double]$maxDim / [double]$pixelH)
            $transform = [Windows.Graphics.Imaging.BitmapTransform]::new()
            $transform.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($pixelW * $scale))
            $transform.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($pixelH * $scale))
            $bitmap = Invoke-WinRtAsync `
                -AsyncOp ($decoder.GetSoftwareBitmapAsync(
                    [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
                    [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied,
                    $transform,
                    [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
                    [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage
                )) `
                -ResultType ([Windows.Graphics.Imaging.SoftwareBitmap])
        } else {
            $bitmap = Invoke-WinRtAsync `
                -AsyncOp ($decoder.GetSoftwareBitmapAsync()) `
                -ResultType ([Windows.Graphics.Imaging.SoftwareBitmap])
        }

        $ocrResult = Invoke-WinRtAsync `
            -AsyncOp ($OcrEngine.RecognizeAsync($bitmap)) `
            -ResultType ([Windows.Media.Ocr.OcrResult])

        $linesList = New-Object 'System.Collections.Generic.List[string]'
        foreach ($line in $ocrResult.Lines) {
            if ($null -ne $line -and $null -ne $line.Text) {
                $linesList.Add([string]$line.Text)
            }
        }

        $linesArray = $linesList.ToArray()
        $joinedText = [string]::Join("`n", $linesArray)

        return [ordered]@{
            text  = $joinedText
            lines = @($linesArray)
        }
    } catch {
        return [ordered]@{
            text  = ''
            lines = @()
            error = $_.Exception.Message
        }
    } finally {
        if ($null -ne $bitmap) {
            try { $bitmap.Dispose() } catch {}
        }
        if ($null -ne $stream) {
            try { $stream.Dispose() } catch {}
        }
    }
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

if (-not [System.IO.File]::Exists($InputJson)) {
    throw "InputJson file does not exist: $InputJson"
}

$rawInput = [System.IO.File]::ReadAllText($InputJson, [System.Text.Encoding]::UTF8)
if ([string]::IsNullOrWhiteSpace($rawInput)) {
    $imagePaths = @()
} else {
    $parsed = $rawInput | ConvertFrom-Json
    if ($null -eq $parsed) {
        $imagePaths = @()
    } elseif ($parsed -is [System.Array]) {
        $imagePaths = @($parsed)
    } else {
        $imagePaths = @([string]$parsed)
    }
}

$results = [ordered]@{}

if ($imagePaths.Count -gt 0) {
    $ocrEngine = Initialize-OcrEngine
    foreach ($imgPath in $imagePaths) {
        $pathStr = [string]$imgPath
        $results[$pathStr] = Invoke-ImageOcr -ImagePath $pathStr -OcrEngine $ocrEngine
    }
}

$outDir = [System.IO.Path]::GetDirectoryName([System.IO.Path]::GetFullPath($OutputJson))
if (-not [string]::IsNullOrEmpty($outDir) -and -not [System.IO.Directory]::Exists($outDir)) {
    [System.IO.Directory]::CreateDirectory($outDir) | Out-Null
}

if ($results.Count -eq 0) {
    $jsonOut = '{}'
} else {
    $jsonOut = $results | ConvertTo-Json -Depth 6 -Compress
}

[System.IO.File]::WriteAllText($OutputJson, $jsonOut, $utf8NoBom)
