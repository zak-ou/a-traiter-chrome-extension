$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifest = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'manifest.json') | ConvertFrom-Json
if ($manifest.manifest_version -ne 3 -or $manifest.version -notmatch '^\d+\.\d+\.\d+$') {
  throw 'Manifest ou version invalide.'
}
$archiveDir = Join-Path $root 'dist'
New-Item $archiveDir -ItemType Directory -Force | Out-Null
$zip = Join-Path $archiveDir "a-traiter-$($manifest.version).zip"
$files = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
$pending = [Collections.Generic.Queue[string]]::new()
foreach ($item in @('manifest.json', $manifest.background.service_worker, $manifest.action.default_popup, $manifest.side_panel.default_path, 'library.html')) {
  $pending.Enqueue($item)
}
foreach ($script in $manifest.content_scripts) { foreach ($item in @($script.js)+@($script.css)) { if ($item) {$pending.Enqueue($item)} } }
foreach ($icon in @($manifest.icons, $manifest.action.default_icon)) {
  foreach ($value in $icon.PSObject.Properties.Value) { $pending.Enqueue($value) }
}
while ($pending.Count) {
  $name = $pending.Dequeue()
  if ($name -notmatch '^[a-z0-9_/-]+\.(?:js|html|css|json|png)$' -or $name.StartsWith('/')) {
    throw "Ressource invalide : $name"
  }
  if (-not $files.Add($name)) { continue }
  $source = Join-Path $root $name
  if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Fichier absent : $name" }
  if ($name.EndsWith('.png')) { continue }
  $code = Get-Content -Raw -Encoding UTF8 -LiteralPath $source
  if ($code -match '(?i)\bgsk_[a-z0-9_-]{12,}\b' -or $code -match '(?i)-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----') {
    throw "Motif de secret détecté dans $name"
  }
  if ($name.EndsWith('.html')) {
    foreach ($scriptTag in [regex]::Matches($code,'(?is)<script\b[^>]*>(.*?)</script>')) {
      if ($scriptTag.Groups[1].Value.Trim()) { throw "Script incorporé dans $name" }
    }
    foreach ($match in [regex]::Matches($code,'<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"')) {
      $pending.Enqueue($match.Groups[1].Value)
    }
  }
  if ($name -eq $manifest.background.service_worker) {
    foreach ($match in [regex]::Matches($code,'importScripts\(([^)]+)\)')) {
      foreach ($dependency in [regex]::Matches($match.Groups[1].Value,'"([^"]+)"')) {
        $pending.Enqueue($dependency.Groups[1].Value)
      }
    }
  }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
$archive = [IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($name in @($files | Sort-Object)) {
    $entry = $archive.CreateEntry($name,[IO.Compression.CompressionLevel]::Optimal)
    $entry.LastWriteTime = [DateTimeOffset]::new(2020,1,1,0,0,0,[TimeSpan]::Zero)
    $sourceStream = [IO.File]::OpenRead((Join-Path $root $name))
    $targetStream = $entry.Open()
    try { $sourceStream.CopyTo($targetStream) }
    finally { $targetStream.Dispose(); $sourceStream.Dispose() }
  }
} finally { $archive.Dispose() }
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
  $difference = Compare-Object @($files | Sort-Object) @($archive.Entries.FullName | Sort-Object)
  if ($difference) { throw "Contenu de l’archive inattendu." }
  $reader = [IO.StreamReader]::new($archive.GetEntry('manifest.json').Open())
  try { $actualManifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
  if ($actualManifest.version -ne $manifest.version) { throw 'Version empaquetée incohérente.' }
  Write-Output "$($archive.Entries.Count) fichiers vérifiés dans $zip"
} finally { $archive.Dispose() }
Get-FileHash -LiteralPath $zip -Algorithm SHA256
