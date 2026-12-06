# Atualização cumulativa do J.A.R.V.I.S.

Este pacote reúne as melhorias anteriores de pontos e controle de acesso e as novidades desta etapa. Foi preparado sobre o `JARVIS_ANALISE.zip` enviado nesta conversa, combinando também as alterações de `JARVIS_ATUALIZACOES.zip`. Ele contém somente arquivos de código, testes e documentação alterados ou novos. Não inclui `.env`, `auth/`, `data/`, `logs/`, `memory/` ou `node_modules/`.

## 1. Recursos preservados da atualização anterior

- Identidade visual cyberpunk em mensagens do assistente e rodapé discreto de pontos.
- Saldo persistente de pontos também para o proprietário, com cobrança idempotente e migração compatível do SQLite.
- Modos de acesso `privado`, `grupos autorizados` e `geral`, com grupos autorizados individualmente.
- Administração e alterações de acesso restritas ao número/LID do proprietário.
- Envio confirmado de MP4 local em `data/files`, com validação de formato e limite de 20 MB.
- Envio de áudio local com validação de formato e tamanho.

## 2. Downloads por YouTube, Instagram e TikTok

O módulo novo `src/tools/downloads.js` adapta as rotas de download que o Nazuna usa na Vex API. O Nazuna não fazia esses downloads somente com FFmpeg: ele consultava um serviço externo.

- **YouTube:** pesquisa por texto ou link; envia áudio MP3 ou vídeo MP4.
- **TikTok:** pesquisa por texto ou link público; envia MP4.
- **Instagram:** aceita link público de Reel/post e tenta enviar as mídias retornadas (até 3 arquivos).

Acrescente ao `.env` existente, sem apagar as demais variáveis:

```env
MEDIA_API_BASE_URL=https://vexapi.com.br
MEDIA_API_KEY=SUA_CHAVE
```

Não reutilizei nem incluí a chave do arquivo de configuração do Nazuna. A chave pessoal deve ficar somente no `.env` do JARVIS e não deve ir para o GitHub nem ser compartilhada. O site da Vex informa 15 requisições gratuitas por dia; confirme limites e condições na sua própria conta.

**Limites e observações:** cada arquivo tem limite de 20 MB; são aceitos apenas endpoints HTTPS; endereços privados/rede local são bloqueados; não há tentativa de contornar login, DRM ou restrições de acesso. Salve apenas conteúdo que você tenha direito de baixar. A rota do Instagram foi encontrada no código do Nazuna, mas não aparece na lista pública de rotas da documentação consultada, então depende de a Vex mantê-la ativa.

Exemplos de pedidos:

- `Jarvis, baixe esta música do YouTube em MP3: [link]`
- `Jarvis, envie este vídeo do YouTube em MP4: [link]`
- `Jarvis, pesquise no YouTube: [termo]`
- `Jarvis, baixe este TikTok: [link]`
- `Jarvis, baixe este Reel: [link]`

A ferramenta de pesquisa/link de vídeo anterior continua presente; o download usa a nova ferramenta `media_download`.

## 3. Botão do canal oficial

O envio de texto usa um botão Native Flow `cta_url` com o rótulo `📢 Acessar canal oficial`. Em mensagens com GIF, o vídeo continua sendo enviado com a legenda original e o CTA aparece em uma mensagem curta separada, sem repetir a saudação. O botão também acompanha a lista de seleção de qualidade quando o endereço está configurado.

O destino vem exclusivamente de `CHANNEL_URL` no `.env`, validado como HTTPS. Não há URL padrão no código. Sem essa variável, nenhum link ou botão de canal é enviado. `CHANNEL_TITLE` e `CHANNEL_BODY` são opcionais: personalizam o cabeçalho e o texto da mensagem compacta usada junto a GIFs; o rótulo do botão permanece fixo como solicitado.

## 4. Painel rápido ADM

No chat privado do proprietário, envie `menu adm`, `painel adm` ou `acessos rapidos`. O painel reúne atalhos para: adicionar/remover/consultar pontos, consultar histórico, autorizar/bloquear usuários, configurar modos de acesso, administrar grupos autorizados, trocar/listar modelos e executar auditoria.

O painel não é mostrado em grupos. Usuários comuns recebem comando restrito. O código continua validando o proprietário pelo número/LID configurado; a IA pode redigir ou personalizar mensagens, mas não recebe privilégios administrativos.

## 5. GIF junto da saudação

Coloque o GIF neste caminho dentro da pasta do projeto:

```text
midia/jarvis.gif
```

Quando alguém enviar somente `Jarvis`, o JARVIS converte o GIF em MP4 compatível com o envio animado do WhatsApp (`gifPlayback=true`) e envia o vídeo com a saudação na legenda, em uma única mensagem. Isso requer FFmpeg. Se o arquivo não existir ou a conversão falhar, a saudação em texto continua funcionando. O GIF não é incluído no pacote: você adiciona o seu próprio arquivo depois.

## 6. Aplicação no Termux

1. Pare o JARVIS e faça um backup da pasta `~/jarvis`.
2. Faça também backup de `data/jarvis.db`, `data/jarvis.db-wal` e `data/jarvis.db-shm`, se existirem; copie-os juntos com o bot parado.
3. Extraia o ZIP cumulativo dentro de `~/jarvis`, preservando as pastas.
4. Acrescente `MEDIA_API_BASE_URL` e `MEDIA_API_KEY` ao `.env` já existente.
5. Quando tiver o GIF, coloque-o em `~/jarvis/midia/jarvis.gif`.
6. Execute `npm test` antes de iniciar o bot.

Nenhuma chave, sessão do WhatsApp, banco de dados ou memória pessoal foi incluída. A pasta `memory/` não veio no ZIP-base analisado; os arquivos temporários vazios usados para a suíte de testes ficaram fora do pacote.

## Downloads v2 (03/11/2026)
- Novo módulo `src/downloads/` (gerenciador + provedores yt-dlp, cobalt próprio e Vex) no lugar de `src/tools/downloads.js`.
- Link no chat → ficha (título, autor, duração, prévia, qualidades reais) → escolha por número/`mp3`/`720p` → envio. Detalhes em `DOWNLOADS.md`.
- `npm run probe` testa os provedores e links na sua máquina. Testes: 108 passando (yt-dlp simulado por um executável falso).
