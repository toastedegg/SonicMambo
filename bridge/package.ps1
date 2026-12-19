# Run before `npm run build` to include the optional Windows companion in the website.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$build = Join-Path $root 'reports/portable-bridge'
$downloads = Join-Path $root 'public/downloads'
$project = Join-Path $PSScriptRoot 'SonicMamboBridge.csproj'

dotnet publish $project -r win-x64 -c Release --self-contained true -o $build `
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
    -p:EnableCompressionInSingleFile=true -p:DebugType=None
if ($LASTEXITCODE -ne 0) { throw 'Windows bridge publish failed.' }

New-Item -Path $downloads -ItemType Directory -Force | Out-Null
Compress-Archive -LiteralPath (Join-Path $build 'sonicmambo-bridge.exe') `
    -DestinationPath (Join-Path $downloads 'SonicMambo-Windows-x64.zip') `
    -CompressionLevel NoCompression -Force
