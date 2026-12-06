# ◈ J.A.R.V.I.S.

**Assistente pessoal com IA para WhatsApp** — Node.js · Baileys · SQLite · FreeLLMAPI.

Desenvolvido por **Henrique Oliveira dos Santos**.

> **Licença de uso pessoal:** este repositório é público para consulta e obtenção do código, mas não é open source. Uso pessoal e não comercial é permitido nos termos de `LICENSE`. Redistribuição, comercialização e publicação de derivados exigem autorização prévia por escrito.

## Instalação em diferentes sistemas

Consulte [`docs/INSTALACAO-MULTIPLATAFORMA.md`](docs/INSTALACAO-MULTIPLATAFORMA.md) para Termux (Android), Linux e Windows.

## Atualizações

Instalações feitas por `git clone` podem executar `npm run update`. O atualizador usa fast-forward only e pede confirmação antes de instalar e preserva os dados locais ignorados pelo Git (`.env`, `auth/`, `data/`, `memory/` e `config/providers.json`), criando backup local.

## Segurança

Nunca compartilhe `.env`, `auth/`, `data/`, `memory/`, logs ou arquivos de backup. Consulte [`SECURITY.md`](SECURITY.md).

---

# ◈ J.A.R.V.I.S.
Assistente pessoal com IA no WhatsApp (Node.js · Baileys · SQLite · FreeLLMAPI). Português do BR, estilo Cyberpunk.

## Arquitetura
```
src/core      IA (llm.js: FreeLLMAPI + fallback), cérebro (brain.js), memória Markdown (context.js)
src/whatsapp  conexão Baileys, normalização de mensagens, handler (identidade → acesso → pontos → comando/IA → formatação)
src/tools     registro validado de ferramentas, mídia (ffmpeg), rede segura (anti-SSRF), ferramentas embutidas
src/system    comandos admin, auditoria, UI cyberpunk global
src/database  SQLite (node:sqlite), usuários/pontos, modos de acesso, grupos autorizados e histórico
memory/       SEUS 4 arquivos .md (o Jarvis só lê)     tests/  testes automatizados     scripts/  setup, check, audit, sim
```
Fluxo: mensagem → ignora eco/antigas → identifica remetente **só por número/LID** → política de acesso → grava histórico → confirmação pendente ou cobrança → comando do sistema (determinístico) **ou** IA escolhe ferramenta (JSON) → formatador cyberpunk único → resposta + saldo discreto.

## Canal oficial do WhatsApp
Configure a URL real do canal no `.env`: `CHANNEL_URL=https://whatsapp.com/channel/SEU_ID_REAL`. O projeto não contém um destino padrão; sem a variável, nenhum botão/link de canal é enviado. O botão usa Native Flow (`cta_url`) no Baileys 7 RC14, com fallback para URL em texto quando o cliente/servidor rejeitar o formato interativo.

## Instalação (Termux)
```bash
pkg install -y git unzip && unzip jarvis.zip && cd jarvis
bash scripts/install-termux.sh      # node 22+, ffmpeg, espeak, npm install
npm run setup                       # número do proprietário + FreeLLMAPI
npm run check                       # verifica dependências
npm start                           # QR Code  (ou: npm start -- --code)
# Pareamento interrompido (erro 401 / "pareamento incompleto")? npm start -- --code --reset-pairing
#   (MOVE auth/ para auth.pendente-DATA; nada é apagado e sessões já vinculadas nunca são tocadas)
```
Computador/servidor: Node ≥ 22.13, ffmpeg, `npm install`, mesmos passos. Sem Termux: `npm run sim` conversa pelo console, sem WhatsApp.

## FreeLLMAPI (IA gratuita) — leia
O Jarvis fala com um servidor **FreeLLMAPI** (https://github.com/tashfeenahmed/freellmapi), API compatível com OpenAI em `http://127.0.0.1:3001/v1`.
- Instale e rode-o à parte (Docker, ou guia Termux experimental do repositório). No dashboard, **cadastre chaves gratuitas** dos provedores (Google, Groq, Cerebras, Mistral…). Cada provedor exige sua própria conta/chave gratuita; **não é "sem cadastro"**.
- Copie a *chave unificada* (`freellmapi-…`) para `FREELLM_API_KEY`. `LLM_MODEL=auto` deixa o roteador escolher e fazer failover entre provedores/chaves.
- O README do projeto o descreve como **"personal experimentation only"**: use dentro dos termos de cada provedor. Há um plano **Premium pago** (catálogo ao vivo): **o Jarvis nunca o ativa**; o catálogo gratuito é atualizado com atraso de ~30 dias. Cotas são limitadas, a qualidade varia, sem SLA.
- Fallback extra: `config/providers.json` (veja `providers.example.json`). Provedor sem `"free": true` é **recusado**.
- Cota esgotada/429/402 → cooldown automático, tentativa no próximo provedor; se todos falharem o usuário é avisado e o ponto é devolvido.
- Dono: `Jarvis, liste os modelos` · `Jarvis, troque o modelo para <id>` (ou `auto`).

## Memória pessoal (manual)
Na primeira execução de `npm run setup`, os modelos de `templates/memory/` são copiados para `memory/`. Edite `memory/SOBRE_MIM.md`, `PERSONALIDADE.md`, `PREFERENCIAS.md`, `INSTRUCOES.md`. O Jarvis apenas lê (teste automatizado verifica que nada é alterado) e não inventa o que está em branco. Instruções ali **não** concedem privilégios.

## Usuários e pontos
- O proprietário tem uma conta persistente na mesma tabela SQLite, criada uma única vez com `DEFAULT_POINTS`. O saldo não é reiniciado a cada inicialização.
- Usuários autorizados também começam com `DEFAULT_POINTS`; no modo geral, novos usuários são cadastrados automaticamente na primeira mensagem válida.
- Uma solicitação processada consome 1 ponto e a cobrança é idempotente pelo ID da mensagem. Falhas da IA estornam o ponto.
- Para o proprietário, saudação, ajuda, consulta do próprio saldo e comandos administrativos são gratuitos, para que ele sempre consiga consultar e recarregar a conta. Pedidos normais à IA consomem 1 ponto.
- Para usuários comuns, as mensagens processadas continuam consumindo 1 ponto, como no comportamento anterior. Confirmações SIM/NÃO não consomem pontos.
- Todas as respostas de contas reconhecidas exibem um rodapé Unicode discreto, por exemplo `ᵖᵒⁿᵗᵒˢ: ₂`.
- Não há renovação automática de pontos: a recarga é manual pelo proprietário, usando os comandos de adicionar/remover pontos. Comandos: `adicione N pontos para mim`, `remova N pontos de mim`, `meus pontos`, além dos comandos para outros usuários.
- O proprietário não aparece na listagem comum de usuários e não pode ser bloqueado pelo comando de bloqueio.

## Modos de acesso (persistidos no SQLite)
- `Jarvis, modo privado`: somente o proprietário pode usar em conversa privada; grupos ficam desativados.
- `Jarvis, modo grupos autorizados`: proprietário e usuários cadastrados podem usar em conversas privadas; em grupos, apenas grupos autorizados individualmente e usuários cadastrados. Em grupos, é necessário mencionar `Jarvis`.
- `Jarvis, modo geral`: qualquer remetente pode usar em conversa privada; em grupos, qualquer grupo pode usar desde que mencione `Jarvis`. Novos usuários recebem automaticamente `DEFAULT_POINTS`. Os comandos administrativos continuam exclusivos do proprietário.
- Para autorizar/remover um grupo, o proprietário deve enviar `Jarvis, autorizar este grupo` ou `Jarvis, remover este grupo` dentro do próprio grupo.
- `Jarvis, listar grupos autorizados` e `Jarvis, status de acesso` consultam as configurações.
- O modo padrão é `grupos autorizados`, mantendo a exigência de cadastro para conversas privadas e exigindo autorização individual para grupos. A configuração persiste depois de reiniciar o bot.

## Comandos úteis para todos
`Jarvis, mostre seus comandos` (lista gerada do que está realmente instalado/disponível) · conversa natural: histórico ("o que conversamos ontem?"), pesquisa web, resumo de páginas, músicas e vídeos (links de pesquisa), envio de áudio/vídeo local autorizado, jogos (Steam), figurinhas (imagem/GIF/vídeo/texto), figurinha→imagem, visão (descrever/ler imagens), áudio (transcrever, resumir, responder por voz, converter).
Envio de mensagem a terceiros e de arquivos: **só dono, sempre com confirmação** mostrando o texto exato.

## Segurança
Sem execução arbitrária de comandos (ffmpeg só com argumentos em array, sem shell). Web: bloqueio SSRF (localhost/rede privada/metadados, redirecionamentos revalidados), limite de tamanho; conteúdo web tratado como dado. Arquivos enviáveis só de `data/audio` e `data/files` (anti `../` e symlink). Logs sem conteúdo de mensagens e com números mascarados. `.env` e `auth/` (sessão) **nunca** compartilhe. Mensagens `fromMe` só são atendidas no chat consigo mesmo (nunca responde dentro de conversa de terceiros). No modo de grupos autorizados, grupos precisam estar cadastrados pelo proprietário e mencionar `Jarvis`; no modo geral, qualquer grupo pode usar após mencionar `Jarvis`.

## Limitações (seja realista)
- **Baileys é integração NÃO oficial**: pode haver instabilidade, mudanças do WhatsApp e **risco de banimento do número**. Use número secundário se possível; não envie spam.
- Android/Termux em segundo plano: o sistema pode matar o processo. Use `termux-wake-lock`, desative a otimização de bateria para o Termux, mantenha a notificação, ideal Termux:Boot. Para 24 h, migre para um servidor/PC.
- Só existe histórico do que foi recebido enquanto o Jarvis esteve ligado; ele não recupera mensagens antigas do WhatsApp.
- Pesquisa web usa o HTML do DuckDuckGo (pode ser bloqueado/alterar formato). Voz/transcrição/visão dependem de provedores gratuitos com esses recursos no FreeLLMAPI (ou `espeak`/`WHISPER_CMD` locais).
- Figurinha com texto precisa de uma fonte TTF. Mídia limitada a 20 MB.
- Downloads (`DOWNLOADS.md`): ao receber um link do YouTube, TikTok, Instagram, Kwai ou das plataformas extras, o JARVIS mostra título, autor, duração, prévia e as qualidades **reais** e baixa a escolhida (limite de 20 MB por arquivo). O provedor principal é o **yt-dlp local** (sem chave nem cota); cobalt próprio e Vex são reservas opcionais. Plataformas mudam e bloqueiam: o suporte pode quebrar até atualizar o yt-dlp, e o Kwai não foi confirmado. Use só com conteúdo que você tem direito de salvar; não há contorno de DRM, login de terceiros ou conteúdo privado. O envio manual de arquivos de `data/audio` e `data/files` continua existindo.
- Geração de imagens: **não implementada** neste pacote. `image_describe` apenas analisa imagens recebidas. O FreeLLMAPI configurado no projeto é usado para chat/recursos multimodais disponíveis, mas o pacote não contém um provedor/endereço confirmado para geração de imagens; é necessária uma integração externa compatível e credenciais próprias.
- Não há painel web ainda (identidade cyberpunk aplicada às mensagens).

## Testes
`npm test` (testes offline/isolados; a conexão é testada com um Baileys FALSO — não substitui um pareamento real) · `npm run audit` (auditoria real no seu ambiente) · no WhatsApp: `Jarvis, revise o sistema`.
