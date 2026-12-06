<div align="center">
  <img src="https://raw.githubusercontent.com/Henrique-Oliveira-dos-Santos/J.A.R.V.I.S/main/assets/jarvis-brand.svg" alt="J.A.R.V.I.S. — Personal AI Assistant" width="100%">
  <p><strong>Um assistente pessoal com inteligência artificial conectado ao WhatsApp.</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Node.js-22.13%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 22.13+">
    <img src="https://img.shields.io/badge/JavaScript-ES_Modules-F7DF1E?style=for-the-badge&logo=javascript&logoColor=111111" alt="JavaScript ES Modules">
    <img src="https://img.shields.io/badge/Android-Termux-3DDC84?style=for-the-badge&logo=android&logoColor=111111" alt="Android Termux">
  </p>
  <p>
    <img src="https://img.shields.io/badge/WhatsApp-Baileys-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp Baileys">
    <img src="https://img.shields.io/badge/Database-SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite">
    <img src="https://img.shields.io/badge/AI-FreeLLMAPI-00C98D?style=for-the-badge&logo=openai&logoColor=white" alt="FreeLLMAPI">
  </p>
  <p>
    <a href="#-visao-geral">Visão geral</a> •
    <a href="#-recursos">Recursos</a> •
    <a href="#-instalação-rápida">Instalação</a> •
    <a href="#-documentação">Documentação</a> •
    <a href="#-segurança-e-privacidade">Segurança</a>
  </p>
</div>

# J.A.R.V.I.S.

**Assistente pessoal com inteligência artificial para WhatsApp.**  
Desenvolvido em Node.js, com Baileys, SQLite e integração com FreeLLMAPI.

Desenvolvido por **Henrique Oliveira dos Santos**.

> **Licença:** o código é público para consulta, mas não é open source. O uso pessoal e não comercial é permitido conforme os termos de [LICENSE](LICENSE). Redistribuição, comercialização e derivados exigem autorização prévia por escrito.

---

## ◈ Visão geral

O J.A.R.V.I.S. conecta um assistente de IA ao WhatsApp e reúne ferramentas de conversa, automação e mídia em uma aplicação executada localmente.

- **Assistente com IA:** conversa em linguagem natural, histórico e seleção de ferramentas.
- **WhatsApp:** conexão via Baileys, comandos e controles de acesso.
- **Memória configurável:** arquivos Markdown locais, editados pelo proprietário.
- **Usuários e pontos:** cadastro, permissões e controle de uso persistidos em SQLite.
- **Mídia:** ferramentas para áudio, vídeo, imagens e figurinhas, incluindo figurinhas sonoras.
- **Downloads:** integração com yt-dlp e provedores opcionais.
- **Proteções:** validação de ferramentas, controles de arquivos e bloqueios básicos contra SSRF.
- **Manutenção:** configuração inicial, diagnóstico, auditoria e atualização assistida.

Os recursos dependem das ferramentas instaladas, dos serviços externos configurados e das mudanças nas plataformas integradas.

## ⬡ Tecnologias

| Área | Tecnologia |
|---|---|
| Runtime | Node.js 22.13+ |
| Linguagem | JavaScript (ES Modules) |
| WhatsApp | Baileys 7.0.0-rc14 |
| Banco local | SQLite (node:sqlite) |
| IA | FreeLLMAPI (API compatível com OpenAI) |
| Mídia | FFmpeg, yt-dlp e Sharp opcional |
| Testes | Node.js Test Runner |

## 🚀 Instalação rápida

### Termux (Android)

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

O comando `npm run quickstart:termux` inicia o FreeLLMAPI instalado separadamente em `~/freellmapi`, aguarda 8 segundos e então inicia o J.A.R.V.I.S. O log do serviço fica em `~/freellmapi/saida.log`. Se o FreeLLMAPI estiver em outro local, defina `FREELLMAPI_DIR` antes de executar o comando.

### Linux

```bash
git clone https://github.com/Henrique-Oliveira-dos-Santos/J.A.R.V.I.S.git
cd J.A.R.V.I.S
bash scripts/install-linux.sh
npm run setup
npm run check
npm start
```

### Windows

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

O assistente de configuração cria um `.env` local. Informe seu número de proprietário e configure sua própria instância/chave do FreeLLMAPI. Consulte o [guia completo de instalação](docs/INSTALACAO-MULTIPLATAFORMA.md).

## ◈ Configuração da IA

O FreeLLMAPI é um projeto separado e **não está incluído** neste repositório.

1. Instale e execute sua própria instância do FreeLLMAPI.
2. Configure a URL local e a chave unificada no arquivo `.env`.
3. Use `LLM_MODEL=auto` para permitir que o roteador selecione um modelo disponível.

Cada provedor pode exigir conta e chave próprias. Limites, disponibilidade e qualidade variam. O projeto não ativa intencionalmente provedores pagos; provedores extras precisam estar marcados como gratuitos. Leia os termos e a licença dos serviços utilizados.

Para configurações adicionais, consulte [`.env.example`](.env.example) e [`config/providers.example.json`](config/providers.example.json).

## 🗂 Como o projeto está organizado

```text
src/
  core/        IA, contexto e lógica principal
  whatsapp/   conexão, sessões, mensagens e figurinhas
  tools/       ferramentas disponíveis ao assistente
  downloads/   gerenciamento e provedores de downloads
  database/    persistência SQLite
  system/      comandos administrativos, auditoria e interface
assets/        identidade visual e imagens do projeto
scripts/       instalação, configuração, diagnóstico e atualização
config/        exemplos de configuração
docs/          documentação
templates/     modelos de memória pessoal
tests/         testes automatizados
```

Dados privados e gerados durante a execução ficam em diretórios locais ignorados pelo Git, como `auth/`, `data/`, `memory/`, `logs/` e `temp/`.

## ⌘ Comandos

| Comando | Finalidade |
|---|---|
| `npm start` | Inicia somente o assistente |
| `npm run quickstart:termux` | Inicia FreeLLMAPI e J.A.R.V.I.S. no Termux |
| `npm run setup` | Configuração inicial |
| `npm run check` | Verifica dependências |
| `npm test` | Executa os testes automatizados |
| `npm run audit` | Executa a auditoria local |
| `npm run sim` | Simula uma conversa no terminal |
| `npm run probe` | Verifica provedores configurados |
| `npm run update` | Verifica e aplica atualizações após confirmação |

## 🛡 Segurança e privacidade

- Nunca publique `.env`, tokens, chaves, cookies ou credenciais.
- Nunca compartilhe `auth/`: ela contém a sessão vinculada ao WhatsApp.
- Não publique `data/`, bancos SQLite, `memory/`, logs ou backups.
- Use credenciais próprias em cada instalação.
- O atualizador solicita confirmação, usa fast-forward e cria backup dos dados locais antes de atualizar.
- O envio de mensagens a terceiros e arquivos é restrito ao proprietário e exige confirmação no fluxo do aplicativo.

Consulte [SECURITY.md](SECURITY.md) antes de contribuir ou publicar alterações.

## ⚠ Limitações importantes

- A integração com WhatsApp usa uma biblioteca **não oficial**. Mudanças no WhatsApp podem interromper o funcionamento e existe risco de restrições ou banimento da conta. Evite spam e considere usar um número secundário.
- Android pode encerrar processos em segundo plano; a disponibilidade contínua não é garantida no Termux.
- Recursos de IA, voz e visão dependem do FreeLLMAPI e dos provedores disponíveis.
- Downloads dependem de ferramentas e plataformas externas, que podem mudar ou bloquear requisições.
- Os testes automatizados não substituem um teste real de pareamento e uso no WhatsApp.

## 🧪 Testes

Execute:

```bash
npm test
```

Os testes automatizados usam componentes simulados em partes da integração. Um resultado positivo não significa que o pareamento real do WhatsApp ou todos os provedores externos foram validados.

## 📚 Documentação

- [Instalação multiplataforma](docs/INSTALACAO-MULTIPLATAFORMA.md)
- [Segurança](SECURITY.md)
- [Downloads e plataformas](DOWNLOADS.md)
- [Licença](LICENSE)
- [Histórico de atualizações](ATUALIZACAO-JARVIS-1.3.0.md)

---

<div align="center">
  **J.A.R.V.I.S. — Inteligência, automação e praticidade no WhatsApp.**
  <br>
  <sub>Desenvolvido por Henrique Oliveira dos Santos • Projeto independente</sub>
</div>
