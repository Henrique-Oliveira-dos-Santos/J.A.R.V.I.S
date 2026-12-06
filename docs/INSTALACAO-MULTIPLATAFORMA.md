# Instalação do J.A.R.V.I.S.

Requisitos gerais: Git, Node.js 22.13+ e npm. FFmpeg é recomendado para recursos de mídia.

## Termux (Android)

```bash
pkg update -y
pkg install -y git nodejs-lts ffmpeg
git clone https://github.com/Henrique-Oliveira-dos-Santos/J.A.R.V.I.S.git
cd J.A.R.V.I.S
bash scripts/install-termux.sh
npm run setup
npm run check
npm run quickstart:termux
```

O inicializador rápido (`scripts/iniciar-rapido-termux.sh`) ativa o wake-lock, inicia o FreeLLMAPI em `~/freellmapi`, aguarda 8 segundos e então inicia o J.A.R.V.I.S. a partir da pasta clonada. O log do FreeLLMAPI é salvo em `~/freellmapi/saida.log`. Para usar outra pasta, execute `FREELLMAPI_DIR=/caminho/da/freellmapi npm run quickstart:termux`. O FreeLLMAPI precisa estar instalado separadamente; nenhum arquivo dele é incluído neste repositório.

## Linux

```bash
git clone https://github.com/Henrique-Oliveira-dos-Santos/J.A.R.V.I.S.git
cd J.A.R.V.I.S
bash scripts/install-linux.sh
npm run setup
npm run check
npm start
```

## Windows (PowerShell)

Instale Git for Windows e Node.js 22.13+. No PowerShell:

```powershell
git clone https://github.com/Henrique-Oliveira-dos-Santos/J.A.R.V.I.S.git
cd J.A.R.V.I.S
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\install-windows.ps1
npm run setup
npm run check
npm start
```

## Configuração

`npm run setup` cria o arquivo `.env` local e solicita os dados necessários para a instalação. Configure sua própria URL e chave do FreeLLMAPI. Não compartilhe seu `.env` pessoal nem reutilize credenciais de outra pessoa.

Consulte [`.env.example`](../.env.example) para conhecer as opções disponíveis.

## Atualizar

```bash
npm run update
```

O atualizador verifica o repositório remoto, informa as atualizações disponíveis e pede confirmação. Antes de aplicar as alterações, cria backup local de `.env`, `auth/`, `data/`, `memory/` e `config/providers.json`. A atualização usa apenas fast-forward e é interrompida se houver alterações locais não salvas.

## FreeLLMAPI

O FreeLLMAPI é um projeto independente e não está incorporado neste repositório. Instale sua própria instância, configure sua chave e respeite os termos e a licença do projeto e dos provedores conectados.
