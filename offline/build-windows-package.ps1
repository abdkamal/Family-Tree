param(
  [Parameter(Mandatory = $true)] [string] $NodeRuntime,
  [Parameter(Mandatory = $true)] [string] $PostgresRuntime,
  [string] $Destination = (Join-Path $PSScriptRoot "..\dist\FamilyTree-Offline")
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$NodeRuntime = (Resolve-Path $NodeRuntime).Path
$PostgresRuntime = (Resolve-Path $PostgresRuntime).Path
if (-not (Test-Path (Join-Path $NodeRuntime "node.exe"))) { throw "Node runtime غير صالح: $NodeRuntime" }
if (-not (Test-Path (Join-Path $PostgresRuntime "bin\initdb.exe"))) { throw "PostgreSQL runtime غير صالح: $PostgresRuntime" }

Push-Location $Root
try {
  npm run prisma:generate
  npm run build

  if (Test-Path $Destination) { Remove-Item -Recurse -Force $Destination }
  New-Item -ItemType Directory -Force -Path $Destination, (Join-Path $Destination "runtime") | Out-Null
  $items = @(".next", "app", "components", "lib", "public", "prisma", "scripts", "types", "node_modules", "package.json", "next.config.mjs")
  foreach ($item in $items) { Copy-Item -Recurse -Force (Join-Path $Root $item) $Destination }
  Copy-Item -Recurse -Force $NodeRuntime (Join-Path $Destination "runtime\node")
  Copy-Item -Recurse -Force $PostgresRuntime (Join-Path $Destination "runtime\postgres")
  Copy-Item -Force (Join-Path $Root "offline\start-local.cmd") $Destination
  Copy-Item -Force (Join-Path $Root "offline\stop-local.cmd") $Destination
  Copy-Item -Force (Join-Path $Root "offline\README.md") $Destination
  New-Item -ItemType Directory -Force -Path (Join-Path $Destination "data"), (Join-Path $Destination "storage\uploads"), (Join-Path $Destination "storage\backups") | Out-Null
  Write-Host "تم إنشاء الحزمة في: $Destination"
} finally {
  Pop-Location
}
