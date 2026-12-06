$ErrorActionPreference = "Stop"
Write-Host "J.A.R.V.I.S. — instalação Windows"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Instale Git for Windows primeiro." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Instale Node.js 22.13 ou superior." }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw "npm não encontrado." }
$version = (node -p "process.versions.node").Split(".")
if ([int]$version[0] -lt 22 -or ([int]$version[0] -eq 22 -and [int]$version[1] -lt 13)) { throw "Node.js 22.13+ necessário." }
npm install --omit=dev --no-audit --no-fund
New-Item -ItemType Directory -Force -Path data,auth,logs,temp,memory | Out-Null
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env" }
Write-Host "Instalação concluída. Execute: npm run setup; npm run check; npm start"
