param(
  [Parameter(Mandatory = $true)] [string] $NodeRuntime,
  [Parameter(Mandatory = $true)] [string] $PostgresRuntime,
  [string] $Destination = (Join-Path $PSScriptRoot "..\dist\FamilyTree-Offline"),
  [switch] $SkipBuild
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$NodeRuntime = (Resolve-Path $NodeRuntime).Path
$PostgresRuntime = (Resolve-Path $PostgresRuntime).Path
if (-not (Test-Path (Join-Path $NodeRuntime "node.exe"))) { throw "Node runtime غير صالح: $NodeRuntime" }
if (-not (Test-Path (Join-Path $PostgresRuntime "bin\initdb.exe"))) { throw "PostgreSQL runtime غير صالح: $PostgresRuntime" }

Push-Location $Root
try {
  if (-not $SkipBuild) {
    npm run prisma:generate
    npm run build
  }

  if (Test-Path $Destination) { Remove-Item -Recurse -Force $Destination }
  New-Item -ItemType Directory -Force -Path $Destination, (Join-Path $Destination "runtime") | Out-Null
  $items = @(".next", "app", "components", "lib", "public", "prisma", "scripts", "types", "package.json", "next.config.mjs")
  foreach ($item in $items) { Copy-Item -Recurse -Force (Join-Path $Root $item) $Destination }
  # خادم Next.js المستقل يغيّر مجلد العمل إلى .next\standalone، ولذلك يجب
  # وضع ملفات CSS/JS وpublic إلى جانبه كي لا تظهر الواجهة كنص HTML بلا تنسيق.
  $standaloneRoot = Join-Path $Destination ".next\standalone"
  if (Test-Path (Join-Path $standaloneRoot "server.js")) {
    $staticSource = Join-Path $Destination ".next\static"
    if (Test-Path $staticSource) {
      $staticTarget = Join-Path $standaloneRoot ".next\static"
      New-Item -ItemType Directory -Force -Path $staticTarget | Out-Null
      robocopy $staticSource $staticTarget /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
      if ($LASTEXITCODE -gt 7) { throw "فشل نسخ ملفات Next.js الثابتة (robocopy exit $LASTEXITCODE)" }
    }
    $publicSource = Join-Path $Destination "public"
    if (Test-Path $publicSource) {
      $publicTarget = Join-Path $standaloneRoot "public"
      New-Item -ItemType Directory -Force -Path $publicTarget | Out-Null
      robocopy $publicSource $publicTarget /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
      if ($LASTEXITCODE -gt 7) { throw "فشل نسخ public للحزمة المحلية (robocopy exit $LASTEXITCODE)" }
    }
  }
  # robocopy أسرع وأكثر تحملًا للآلاف من ملفات npm من Copy-Item.
  robocopy (Join-Path $Root "node_modules") (Join-Path $Destination "node_modules") /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
  if ($LASTEXITCODE -gt 7) { throw "فشل نسخ node_modules (robocopy exit $LASTEXITCODE)" }
  $nodeDestination = Join-Path $Destination "runtime\node"
  New-Item -ItemType Directory -Force -Path $nodeDestination | Out-Null
  robocopy $NodeRuntime $nodeDestination /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
  if ($LASTEXITCODE -gt 7) { throw "فشل نسخ Node.js runtime (robocopy exit $LASTEXITCODE)" }
  # لا نضم pgAdmin وStackBuilder والوثائق إلى النسخة المحلية؛ PostgreSQL يحتاج
  # فقط البرامج الثنائية والمكتبات وملفات share الخاصة بإنشاء/تشغيل القاعدة.
  $postgresDestination = Join-Path $Destination "runtime\postgres"
  New-Item -ItemType Directory -Force -Path $postgresDestination | Out-Null
  foreach ($item in @("bin", "lib", "share", "server_license.txt", "commandlinetools_3rd_party_licenses.txt")) {
    $source = Join-Path $PostgresRuntime $item
    if (Test-Path $source) {
      if (Test-Path -PathType Container $source) {
        $target = Join-Path $postgresDestination $item
        New-Item -ItemType Directory -Force -Path $target | Out-Null
        robocopy $source $target /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /NFL /NDL /NJH /NJS /NC /NS | Out-Null
        if ($LASTEXITCODE -gt 7) { throw "فشل نسخ PostgreSQL runtime ($item, robocopy exit $LASTEXITCODE)" }
      } else {
        Copy-Item -Force $source $postgresDestination
      }
    }
  }
  Copy-Item -Force (Join-Path $Root "offline\start-local.cmd") $Destination
  Copy-Item -Force (Join-Path $Root "offline\stop-local.cmd") $Destination
  Copy-Item -Force (Join-Path $Root "offline\README.md") $Destination
  New-Item -ItemType Directory -Force -Path (Join-Path $Destination "data"), (Join-Path $Destination "storage\uploads"), (Join-Path $Destination "storage\backups") | Out-Null
  Write-Host "تم إنشاء الحزمة في: $Destination"
} finally {
  Pop-Location
}
