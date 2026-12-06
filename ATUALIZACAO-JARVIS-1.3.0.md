# J.A.R.V.I.S. 1.3.0 — intenções naturais, figurinhas sonoras e reações

Esta é uma atualização incremental sobre a versão 1.2.0. Ela não substitui a autenticação do WhatsApp, o banco de dados, o arquivo `.env`, as memórias ou os dados locais.

## O que mudou

### 1. Reconhecimento de intenções

O classificador agora trabalha com estas categorias: `create_sound_sticker`, `create_sticker`, `download_media`, `react_to_message`, `normal_conversation`, `none` e `unknown`.

A FreeLLMAPI continua sendo utilizada para classificar mensagens. Se a classificação falhar ou a API estiver indisponível, regras locais reconhecem pedidos comuns de figurinha sonora e de download. A classificação não executa ações por conta própria: a execução continua nas funções existentes do Handler, nas ferramentas registradas e nas validações de acesso.

Exemplos de pedidos reconhecidos como figurinha sonora quando há vídeo/áudio compatível: “faz uma figurinha sonora”, “transforma esse vídeo em figurinha com áudio”, “faz um sticker com som”, “faz essa aqui com áudio” e variações próximas.

### 2. Vídeo enviado antes do pedido

O Handler mantém uma referência temporária à mídia mais recente de cada conversa por até 2 minutos, com limite de 40 conversas. Não duplica os buffers de mídia no cache. A mídia atual ou citada tem prioridade; se o usuário enviar o vídeo e depois escrever o pedido, o vídeo recente pode ser recuperado sem exigir resposta/citação.

Para criar uma figurinha sonora a partir de vídeo:
- o vídeo precisa conter uma faixa de áudio;
- o processamento aceita MP4/WEBM identificados pelo projeto;
- a entrada deve respeitar o limite de 20 MB;
- a faixa de áudio deve ter até 15 segundos;
- FFprobe valida a faixa e FFmpeg converte o áudio para Ogg/Opus;
- o primeiro quadro do vídeo é usado como imagem estática da figurinha.

**Limitação importante:** o resultado não é um vídeo animado com áudio. É uma figurinha com imagem estática derivada do primeiro quadro e faixa sonora vinculada pelo formato de mensagem de figurinha sonora já implementado no projeto. Se o vídeo não tiver áudio ou exceder os limites, a criação falha e o ponto é estornado conforme o fluxo existente.

### 3. Download

Os pedidos com links continuam usando o sistema de download já existente, incluindo a ficha de mídia e a seleção de qualidade. Não foi criado um downloader novo nem alteradas as plataformas suportadas. Para iniciar um download, envie o link de uma fonte suportada; classificar a frase como pedido de download não torna um arquivo/link não suportado baixável.

### 4. Reações

O Handler agora chama somente `wa.react()` para reagir à mensagem. Foi removido o envio separado de uma mensagem de texto contendo o mesmo emoji. Há deduplicação por conversa e ID da mensagem. O tratamento de `fromMe`, a restrição a conversas próprias e a proteção anti-eco foram mantidos.

### 5. Compatibilidade

- Nenhuma dependência npm nova foi adicionada.
- A integração FreeLLMAPI existente foi mantida.
- Os comandos administrativos, pontos, downloads e ferramentas existentes foram mantidos.
- O cache recente de mídia é temporário e limitado.
- A autenticação, o banco, `.env`, `auth/`, `data/`, `memory/` e `logs/` não fazem parte deste pacote de atualização; eles permanecem na instalação local durante a sobreposição.

## Arquivos de código alterados

- `src/core/brain.js` — classificação de intenções e fallback local.
- `src/whatsapp/handler.js` — reação sem mensagem extra, deduplicação e contexto temporário de mídia; encaminhamento da faixa de áudio do vídeo.
- `src/whatsapp/sound-sticker.js` — extração/conversão de áudio de MP4/WEBM e quadro estático do vídeo.
- `package.json` e `package-lock.json` — versão do projeto atualizada para 1.3.0, sem dependências novas.
- `tests/handler.test.mjs`, `tests/llm.test.mjs`, `tests/sound-sticker.test.mjs` — testes novos/atualizados.

## Testes executados

Todos os 153 testes foram aprovados quando executados por arquivo/grupo:

| Grupo | Aprovados |
|---|---:|
| handler, LLM, figurinha sonora, conexão, normalização e protocolo | 101 |
| auditoria | 5 |
| banco de dados | 13 |
| downloads | 18 |
| mídia | 7 |
| ferramentas | 9 |
| **Total** | **153/153** |

Também foi executado `npm run check` com código de saída 0. Node, SQLite, Baileys, FFmpeg, FFprobe, libwebp e libopus foram reconhecidos. O verificador informou que `sharp` e `yt-dlp` são opcionais e não estavam instalados neste ambiente; o serviço local da FreeLLMAPI não estava respondendo durante a verificação. O teste de fallback local cobre a classificação de intenção sem resposta da API.

O comando único `npm test` não terminou dentro do limite de execução deste ambiente; por isso, a contagem acima é baseada na execução individual dos 11 arquivos de teste, e não no comando agregado. Não foi realizado teste com uma conta real do WhatsApp nesta execução.

## Atualização segura no Termux

1. Pare o J.A.R.V.I.S. no terminal em que ele está rodando com `Ctrl+C`.
2. Coloque `JARVIS-1.3.0-INTENCOES-NATURAIS-REACTIONS.zip` em `/sdcard/Download/`.
3. Faça backup e valide o arquivo antes de sobrepor os fontes:

```bash
cd "$HOME"
STAMP="$(date +%Y%m%d-%H%M%S)"
tar -czf "$HOME/jarvis-backup-$STAMP.tar.gz" -C "$HOME" jarvis
tar -tzf "$HOME/jarvis-backup-$STAMP.tar.gz" >/dev/null && echo "Backup validado: $HOME/jarvis-backup-$STAMP.tar.gz"
```

4. Extraia em uma pasta temporária e copie os arquivos por cima da instalação:

```bash
mkdir -p "$HOME/jarvis-update-1.3.0"
unzip -o /sdcard/Download/JARVIS-1.3.0-INTENCOES-NATURAIS-REACTIONS.zip -d "$HOME/jarvis-update-1.3.0"
cp -a "$HOME/jarvis-update-1.3.0/jarvis/." "$HOME/jarvis/"
```

O pacote não contém `.env`, `auth/`, `data/`, `memory/` ou `logs/`; portanto, a cópia não substitui esses dados locais. Não apague essas pastas.

5. Entre na pasta e confirme a versão e as dependências:

```bash
cd "$HOME/jarvis"
node -p "require('./package.json').version"
npm install --omit=dev --no-audit --no-fund
npm run check
```

6. Execute os testes (pode demorar no telefone):

```bash
npm test
```

7. Inicie pelo seu inicializador habitual:

```bash
bash "$HOME/iniciar-jarvis.sh"
```

Para testar a figurinha sonora, envie um vídeo MP4/WEBM com áudio, dentro dos limites, e logo depois peça: “Transforma esse vídeo em figurinha com o áudio original, por favor.” O contexto temporário dura 2 minutos. Para testar o download, envie um link suportado e peça para baixar. Para testar a reação, envie uma mensagem comum e confirme que há reação sem mensagem extra contendo somente o emoji.

Se houver algum problema, pare o processo e restaure o backup. Não apague `auth/`, `.env` nem `data/` durante a recuperação.
