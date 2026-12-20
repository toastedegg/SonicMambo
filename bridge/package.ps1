# Rebuild the Windows companion and checksum together when releasing a new bridge.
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
$archive = Join-Path $downloads 'SonicMambo-Windows-x64-v2.zip'
Compress-Archive -LiteralPath (Join-Path $build 'sonicmambo-bridge.exe') `
    -DestinationPath $archive `
    -CompressionLevel NoCompression -Force
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $(Split-Path -Leaf $archive)" | Set-Content -Encoding ascii -LiteralPath "$archive.sha256"
