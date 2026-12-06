#!/data/data/com.termux/files/usr/bin/bash
# Instalação simplificada do J.A.R.V.I.S. no Termux (Android).
set -e
echo "◈ J.A.R.V.I.S. — instalação (Termux)"
termux-setup-storage || true
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts ffmpeg git unzip espeak fontconfig ttf-dejavu || pkg install -y nodejs-lts ffmpeg git unzip espeak
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a<22||(a===22&&b<13)){console.error("Node 22.13+ necessário. Versão: "+process.version);process.exit(1)}'
npm install --omit=dev --no-audit --no-fund
mkdir -p data auth logs temp
[ -f .env ] || cp .env.example .env
chmod 600 .env
termux-wake-lock 2>/dev/null || true
echo; echo "Instalado. Próximos passos:"
echo "  npm run setup   # número do proprietário e FreeLLMAPI"
echo "  npm run check   # verificação de dependências"
echo "  npm start       # escaneie o QR (ou: npm start -- --code)"
echo "Segundo plano: nohup npm start > logs/saida.log 2>&1 &   (veja README: limitações do Android)"
