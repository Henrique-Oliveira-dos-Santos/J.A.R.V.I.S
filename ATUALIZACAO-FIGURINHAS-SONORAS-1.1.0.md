# J.A.R.V.I.S. 1.1.0 — Figurinhas sonoras

## O que esta atualização acrescenta

A versão 1.1.0 adiciona o comando explícito **`figurinha sonora`** ao fluxo atual de mensagens e mídias. A arquitetura, a interface, as cores, os menus, os comandos antigos, os bancos de dados e o sistema de inicialização existentes não foram redesenhados.

- Áudio atual ou citado: cria e envia uma figurinha sonora.
- Áudio + imagem: usa a imagem fornecida como figurinha.
- Áudio sem imagem: gera uma imagem padrão com o gerador de texto/figurinha que já existia no J.A.R.V.I.S.
- Entradas identificadas: OGG, MP3, WAV, MP4/M4A e WEBM, desde que contenham uma faixa de áudio reconhecível pelo FFprobe.
- Limite rígido: 15 segundos. Áudios maiores são recusados integralmente; nenhum corte silencioso é feito.
- Conversão: Ogg/Opus mono, 48 kHz, 32 kbps, usando FFmpeg.
- Arquivos temporários são criados na pasta temporária já configurada pelo projeto e removidos no bloco `finally`.
- A recepção de uma figurinha sonora também expõe a faixa de áudio ao normalizador para que possa ser citada em outro comando.

## Como usar no WhatsApp

**Somente áudio:** envie o áudio e responda à mensagem dele com `figurinha sonora`. O J.A.R.V.I.S. gera a arte padrão.

**Com imagem personalizada:** envie o áudio e responda a ele com uma foto cuja legenda seja `figurinha sonora`. O sistema usa a foto como imagem da figurinha e o áudio citado como faixa sonora.

O comando custa o ponto normalmente cobrado pelo J.A.R.V.I.S. Se o áudio não for anexado/citado ou ocorrer erro de processamento, o ponto é devolvido. O limite máximo é 15 segundos.

## Compatibilidade e protocolo

O `package.json` continua fixando Baileys `7.0.0-rc14`; nenhuma dependência npm foi adicionada ou atualizada. Essa versão não declara diretamente os campos protobuf necessários ao envelope de figurinha sonora. Por isso, a atualização inclui um patch local, limitado à versão exata, para declarar `Message.audioStickerMessage` (campo 134) e `StickerMessage.audioMessage` (campo 26). O patch tem âncoras estritas, cria uma cópia de segurança do arquivo protobuf original no `node_modules` e valida a serialização/desserialização antes de considerar a alteração concluída.

O patch é executado no `postinstall` e também é verificado antes da conexão do WhatsApp. Se a versão do Baileys ou o schema não corresponderem, a funcionalidade sonora é desativada com aviso e os outros recursos continuam disponíveis; o patch falha de forma explícita em vez de modificar um arquivo diferente. A estrutura é baseada em observação/referências comunitárias do protocolo; isso não equivale a uma homologação oficial do WhatsApp.

## Requisitos de execução

- Node.js `>=22.13` (validado no ambiente de testes com Node `22.16.0`).
- Baileys `7.0.0-rc14` (mantido sem atualização).
- FFmpeg com os encoders `libwebp` e `libopus`.
- FFprobe, instalado junto com o pacote FFmpeg do Termux.
- Fonte TTF já utilizada pelo recurso de figurinhas com texto; o instalador Termux original já instala `fontconfig` e `ttf-dejavu`.

Não foi adicionada dependência npm. O `scripts/install-termux.sh` já instala FFmpeg e as fontes necessárias; por isso não foi alterado.

## Testes executados nesta entrega

Ambiente de desenvolvimento: Node `v22.16.0`, Baileys `7.0.0-rc14`, FFmpeg/FFprobe `7.1.5`.

Para evitar que o runner do Node permaneça aberto ao executar todos os arquivos em um único processo, os testes foram executados em dois lotes controlados:

```sh
FILES=$(find tests -maxdepth 1 -name '*.test.mjs' ! -name 'sound-sticker.test.mjs' -print | sort)
node --no-warnings --test --test-force-exit --test-concurrency=1 $FILES
node --no-warnings --test --test-force-exit tests/sound-sticker.test.mjs
```

Resultado agregado: **135 testes aprovados, 0 reprovados, 0 ignorados** (125 no primeiro lote e 10 no segundo). Os testes da funcionalidade cobrem formatos, duração, conversão real FFmpeg/FFprobe, arquivos inválidos, limpeza de temporários, imagem padrão/personalizada, estorno de pontos, recebimento de áudio em figurinha sonora, round-trip protobuf e montagem do envio através de socket simulado.

`node scripts/patch-baileys-sound-sticker.js` também foi executado com sucesso e verificado novamente em modo idempotente. `npm run check` confirmou Node, Baileys, FFmpeg, FFprobe, `libwebp`, `libopus` e fonte TTF. O check opcional de disponibilidade do FreeLLMAPI não passou porque o servidor local `127.0.0.1:3001` não estava ativo; `yt-dlp` opcional também não estava instalado. Nenhum desses itens é requisito para criar a figurinha sonora.

**Não foi feito envio real pelo WhatsApp nem teste em um aparelho Termux físico.** O teste de transporte usa um socket Baileys simulado, e o teste de formato usa arquivos de áudio gerados localmente. A validação final com uma conta WhatsApp e o ambiente Android precisa ser feita depois da atualização no aparelho.

## Arquivos alterados

- `package.json` e `package-lock.json`: versão do projeto `1.1.0` e gancho `postinstall` para o patch protobuf.
- `scripts/check-deps.js`: verifica também FFprobe e o encoder Opus.
- `src/whatsapp/connection.js`: prepara e retransmite o envelope de figurinha sonora com dois uploads de mídia.
- `src/whatsapp/handler.js`: trata o comando, recebe mídia atual/citada e devolve pontos em caso de falha.
- `src/whatsapp/normalize.js`: identifica a faixa de áudio incorporada em figurinhas sonoras recebidas.
- `tests/connection.test.mjs`, `tests/handler.test.mjs`, `tests/normalize.test.mjs`: cobertura de integração e regressão.

## Arquivos novos

- `scripts/patch-baileys-sound-sticker.js`
- `src/whatsapp/sound-sticker-proto.js`
- `src/whatsapp/sound-sticker.js`
- `tests/sound-sticker-proto.test.mjs`
- `tests/sound-sticker.test.mjs`
- `ATUALIZACAO-FIGURINHAS-SONORAS-1.1.0.md`

Nenhum arquivo foi removido. A pasta de sessão `auth/`, `.env`, bancos em `data/`, memória local, logs, temporários e `node_modules` não fazem parte do ZIP distribuível; permanecem intocados na instalação local.

## Atualizar uma instalação existente em `~/jarvis`

O ZIP é um pacote de sobreposição. Ele contém a pasta raiz `jarvis/`, mas não contém autenticação, `.env`, banco de dados, memória local ou dependências instaladas. Não extraia o ZIP diretamente por cima com uma opção que apague arquivos ausentes. Faça um backup e copie somente os arquivos alterados.

1. Pare o processo J.A.R.V.I.S. e confirme que encerrou.
2. Faça backup completo: `tar -czf "$HOME/jarvis-backup-$(date +%Y%m%d-%H%M%S).tar.gz" -C "$HOME" jarvis`.
3. Coloque `jarvis-figurinhas-sonoras-1.1.0.zip` em `/sdcard/Download` e extraia-o em uma pasta temporária.
4. Copie para `~/jarvis` os arquivos listados na seção “Arquivos alterados” e “Arquivos novos”, mantendo seus caminhos relativos. Não copie diretórios `auth`, `data`, `memory`, `logs`, `temp` ou `node_modules` do pacote.
5. Execute `node scripts/patch-baileys-sound-sticker.js`. Se Baileys não estiver instalado, execute `npm install --omit=dev --no-audit --no-fund` e repita o patch. Não use `npm ci` nem `npm update` para esta atualização.
6. Execute `npm run check` e os testes controlados acima.
7. Confira seu script particular `~/iniciar-jarvis.sh`. Se ele continuar entrando em `~/jarvis` e chamando `npm start`, mantenha-o e inicie com `bash "$HOME/iniciar-jarvis.sh"`. Esse script pessoal não estava dentro do ZIP recebido e, portanto, não foi modificado nem validado nesta entrega.

O `scripts/install-termux.sh` do projeto já instala `nodejs-lts`, `ffmpeg`, `fontconfig` e `ttf-dejavu`; não é necessário reinstalar todo o Termux para esta funcionalidade.

## Restauração

O backup completo permite recuperar todo o estado original. Para voltar apenas o código anterior preservando dados que tenham sido criados depois da atualização, extraia o backup em uma pasta de restauração e copie de volta os arquivos modificados listados acima. Remova somente os arquivos novos desta versão e restaure `node_modules/baileys/WAProto/index.js` a partir do backup. Não substitua `auth/`, `.env`, `data/` ou `memory/` durante esse rollback seletivo, a menos que um desses dados tenha sido danificado e você queira restaurar especificamente a cópia antiga.
