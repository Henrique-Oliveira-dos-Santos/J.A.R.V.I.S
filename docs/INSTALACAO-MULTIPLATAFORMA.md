# Instalação do J.A.R.V.I.S.

Requisitos: Git, Node.js 22.13+ e npm. FFmpeg é recomendado para recursos de mídia.

## Termux (Android)
```bash
pkg update -y
pkg install -y git nodejs-lts ffmpeg
git clone <URL-DO-REPOSITORIO> JARVIS
cd JARVIS
bash scripts/install-termux.sh
npm run setup
npm run check
npm start
```

## Linux
```bash
git clone <URL-DO-REPOSITORIO> JARVIS
cd JARVIS
bash scripts/install-linux.sh
npm run setup
npm run check
npm start
```

## Windows (PowerShell)
Instale Git for Windows e Node.js 22.13+. Clone o repositório e, dentro da pasta:
```powershell
git clone <URL-DO-REPOSITORIO> JARVIS
cd JARVIS
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\install-windows.ps1
npm run setup
npm run check
npm start
```

## Configuração
`npm run setup` cria o `.env` local com os dados de cada instalação. Configure a URL/chave do FreeLLMAPI e demais serviços usando credenciais próprias. Não copie seu `.env` pessoal para outras pessoas.

## Atualizar
```bash
npm run update
```
O atualizador busca o upstream Git, mostra quantos commits estão disponíveis e pede confirmação antes de instalar. Cria backup local de `.env`, `auth/`, `data/`, `memory/` e `config/providers.json`, e aplica apenas fast-forward. Se houver alterações locais, interrompe para evitar sobrescrevê-las. Esses dados permanecem ignorados pelo Git.

## FreeLLMAPI
O FreeLLMAPI é um projeto separado e não está incorporado neste repositório. Instale-o separadamente e configure sua própria instância e chave. Respeite a licença e os termos do projeto e dos provedores conectados.
