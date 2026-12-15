$ErrorActionPreference = 'Stop'
$source = 'https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml'
[xml]$document = (Invoke-WebRequest -UseBasicParsing -Uri $source).Content
$table = [ordered]@{}
$entries = $document.ISO_4217.CcyTbl.CcyNtry | Where-Object {
  $_.Ccy -and $_.CcyNm.IsFund -ne 'true' -and $_.CcyMnrUnts -match '^\d+$'
} | Sort-Object Ccy -Unique
foreach ($entry in $entries) { $table[$entry.Ccy] = [int]$entry.CcyMnrUnts }
if (!$table.Contains('CAD') -or !$document.ISO_4217.Pblshd) { throw 'Invalid SIX data' }
$catalog = [ordered]@{ published = $document.ISO_4217.Pblshd; source = $source; units = $table }
$target = Join-Path $PSScriptRoot '../src/currencies.json'
[IO.File]::WriteAllText($target, (($catalog | ConvertTo-Json -Depth 3) + [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
Write-Output "$($table.Count) ISO 4217 currencies, $($catalog.published)"
