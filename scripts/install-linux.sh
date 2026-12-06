#!/usr/bin/env bash
set -euo pipefail
echo "◈ J.A.R.V.I.S. — instalação Linux"
command -v git >/dev/null || { echo "Instale Git primeiro."; exit 1; }
command -v node >/dev/null || { echo "Instale Node.js 22.13 ou superior."; exit 1; }
command -v npm >/dev/null || { echo "Instale npm."; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a<22||(a===22&&b<13)){console.error("Node 22.13+ necessário: "+process.version);process.exit(1)}'
if ! command -v ffmpeg >/dev/null; then
  echo "Aviso: FFmpeg não encontrado. Alguns recursos de mídia podem não funcionar."
fi
npm install --omit=dev --no-audit --no-fund
mkdir -p data auth logs temp memory
[ -f .env ] || cp .env.example .env
chmod 600 .env
echo "Instalação concluída. Execute: npm run setup && npm run check && npm start"
