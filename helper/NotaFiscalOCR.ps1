param([ValidateSet('Prepare','OCR')][string]$Mode)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    if ($Mode -eq 'Prepare') {
        $arch = $env:POS_NF_ARCH
        if ($arch -eq 'x64') { $hash = '7af887b8d1644395b5b2f536c67e58c8901e6cd5d3ae78b6d1aa94e6cb92017f' }
        elseif ($arch -eq 'x86') { $hash = 'deb766c842e6f58872434def3065b9bee5fabadc72e2778ae348153b2ebfdc98' }
        else { throw 'Arquitetura do leitor PDF nao suportada.' }
        $dest = $env:POS_NF_ENGINE
        if (Test-Path -LiteralPath (Join-Path $dest 'bin\pdfium.dll') -PathType Leaf) { [Console]::WriteLine('OK'); exit 0 }
        $work = Join-Path ([IO.Path]::GetTempPath()) ('PositivaPdfium-' + [Guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $work | Out-Null
        try {
            $archive = Join-Path $work 'pdfium.tgz'
            $url = 'https://github.com/bblanchon/pdfium-binaries/releases/download/chromium/8193/pdfium-win-' + $arch + '.tgz'
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 60
            if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash) { throw 'Integridade do leitor PDF nao confirmada.' }
            $unpack = Join-Path $work 'unpack'
            New-Item -ItemType Directory -Path $unpack | Out-Null
            $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
            if (!(Test-Path -LiteralPath $tar)) { throw 'O Windows nao possui tar.exe para instalar o leitor PDF.' }
            & $tar -xzf $archive -C $unpack
            if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath (Join-Path $unpack 'bin\pdfium.dll') -PathType Leaf)) { throw 'Falha ao extrair o leitor PDF.' }
            New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
            if (!(Test-Path -LiteralPath $dest)) { Move-Item -LiteralPath $unpack -Destination $dest }
            if (!(Test-Path -LiteralPath (Join-Path $dest 'bin\pdfium.dll') -PathType Leaf)) { throw 'Leitor PDF nao instalado.' }
        } finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
        [Console]::WriteLine('OK'); exit 0
    }
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
    $null = [Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime]
    $null = [Windows.Data.Pdf.PdfPageRenderOptions,Windows.Data.Pdf,ContentType=WindowsRuntime]
    $null = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapAlphaMode,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
    $null = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
    $null = [Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $asAction = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and !$_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
    function Await-Result($operation, [Type]$type) {
        $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
        $task.GetAwaiter().GetResult()
    }
    function Await-Action($operation) { $task = $asAction.Invoke($null, @($operation)); [void]$task.GetAwaiter().GetResult() }
    $language = [Windows.Globalization.Language]::new('pt-BR')
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('pt-PT')) }
    if ($null -eq $engine) { throw 'OCR em portugues indisponivel. Instale o reconhecimento optico de caracteres de Portugues nas configuracoes de idioma do Windows.' }
    $file = Await-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:POS_NF_FILE)) ([Windows.Storage.StorageFile])
    $pdf = Await-Result ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
    $results = @()
    foreach ($index in ($env:POS_NF_PAGES -split ',')) {
        $i = [int]$index
        if ($i -lt 0 -or $i -ge $pdf.PageCount) { throw 'Pagina OCR invalida.' }
        $page = $pdf.GetPage([uint32]$i)
        $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
        $bitmap = $null; $converted = $null
        try {
            $max = [Math]::Min(3000, [Windows.Media.Ocr.OcrEngine]::MaxImageDimension)
            $ratio = [Math]::Min($max / $page.Size.Width, $max / $page.Size.Height)
            $options = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
            $options.DestinationWidth = [uint32][Math]::Max(1,[Math]::Floor($page.Size.Width * $ratio))
            $options.DestinationHeight = [uint32][Math]::Max(1,[Math]::Floor($page.Size.Height * $ratio))
            $null = Await-Action ($page.RenderToStreamAsync($stream,$options))
            [void]$stream.Seek(0)
            $decoder = Await-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $bitmap = Await-Result ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $converted = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert($bitmap,[Windows.Graphics.Imaging.BitmapPixelFormat]::Gray8)
            $ocr = Await-Result ($engine.RecognizeAsync($converted)) ([Windows.Media.Ocr.OcrResult])
            $text = ($ocr.Lines | ForEach-Object { $_.Text }) -join "`n"
            if ($text.Length -gt 8000) { $text = $text.Substring(0,8000) }
            # Coordenadas OCR normalizadas para pontos PDF (origem inferior esquerda).
            $layout = New-Object 'System.Collections.Generic.List[object]'
            $sx = 0.75 * $page.Size.Width / $options.DestinationWidth
            $sy = 0.75 * $page.Size.Height / $options.DestinationHeight
            foreach ($line in $ocr.Lines) {
                $chunk = ''; $left = 0.0; $right = 0.0; $y = 0.0; $top = 0.0
                foreach ($word in $line.Words) {
                    $rect = $word.BoundingRect
                    $wx = $rect.X * $sx; $wr = ($rect.X + $rect.Width) * $sx
                    $wy = 0.75 * $page.Size.Height - ($rect.Y + $rect.Height) * $sy
                    $wt = 0.75 * $page.Size.Height - $rect.Y * $sy
                    if ($chunk -and $wx - $right -gt 12) {
                        if ($layout.Count -lt 400) { [void]$layout.Add(@([Math]::Round($left,1),[Math]::Round($y,1),[Math]::Round($right,1),[string]$chunk,[Math]::Round($y,1),[Math]::Round($top,1))) }
                        $chunk = ''
                    }
                    if (!$chunk) { $left = $wx; $y = $wy; $top = $wt; $chunk = [string]$word.Text } else { $chunk += ' ' + $word.Text; $top = [Math]::Max($top,$wt); $y = [Math]::Min($y,$wy) }
                    $right = $wr
                }
                if ($chunk -and $layout.Count -lt 400) { [void]$layout.Add(@([Math]::Round($left,1),[Math]::Round($y,1),[Math]::Round($right,1),[string]$chunk,[Math]::Round($y,1),[Math]::Round($top,1))) }
            }
            $results += @{ index = $i; text = [string]$text; layout = @($layout.ToArray()) }
        } finally { if ($converted) { [void]$converted.Dispose() }; if ($bitmap) { [void]$bitmap.Dispose() }; [void]$stream.Dispose(); [void]$page.Dispose() }
    }
    [Console]::WriteLine('POS_NF_JSON:' + (@{ pages = @($results); language = $engine.RecognizerLanguage.LanguageTag } | ConvertTo-Json -Depth 8 -Compress))
} catch { [Console]::Error.WriteLine(('Modo {0}; linha {1}: {2}' -f $Mode,$_.InvocationInfo.ScriptLineNumber,$_.Exception.Message)); exit 1 }
