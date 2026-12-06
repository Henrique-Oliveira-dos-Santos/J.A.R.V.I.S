> **Histórico:** este documento descreve a versão 1.2.0. O comportamento foi atualizado na versão 1.3.0; consulte `ATUALIZACAO-JARVIS-1.3.0.md` para as correções atuais de reação, mídia e reconhecimento de intenções.

# J.A.R.V.I.S. 1.2.0 — interpretação natural e reação emoji com LLM

## O que muda

Esta atualização mantém o cliente LLM/FreeLLMAPI já existente. Não adiciona outro provedor, outra IA ou dependência npm.

### 1. Entendimento de pedidos de figurinha sonora

Antes de processar os caminhos usuais da mensagem, o J.A.R.V.I.S. faz uma classificação curta usando a LLM atual. Ela recebe o texto, os tipos de mídia anexados/citados e um trecho curto do histórico da conversa. A resposta é limitada a JSON com uma intenção (`none` ou `create_sound_sticker`) e uma reação emoji permitida.

Assim, frases como “faz essa aqui com aquele som”, “transforma esse áudio numa figurinha” e “coloca essa foto junto com esse áudio” podem acionar a função sem exigir a expressão literal `figurinha sonora`.

O classificador não executa ferramentas nem concede permissões. A execução continua no `Handler` e usa o `SoundStickerService` já existente, com o limite de 15 segundos e a validação de mídia já implementados.

Para usar áudio/imagem enviados em outra mensagem, responda/cite essa mensagem no WhatsApp. O normalizador reconhece mídia da mensagem atual e da mensagem citada. O histórico textual por si só não recupera bytes de anexos antigos que não foram citados.

### 2. Emoji em todas as mensagens aceitas

Para cada mensagem válida que passa pelas regras de acesso e deduplicação:

1. A LLM escolhe um emoji com base no texto e no contexto textual recente.
2. O J.A.R.V.I.S. envia esse emoji como uma mensagem curta, citando a mensagem original quando o evento Baileys fornece o objeto bruto.
3. Em seguida, reage à mensagem original com o mesmo emoji.
4. Só depois executa o fluxo existente e envia a resposta textual, arquivo, confirmação ou resultado.

Mensagens negadas por política de acesso, mensagens duplicadas/antigas, status e eventos de protocolo continuam sem resposta/reação, respeitando as proteções anteriores.

A classificação é uma chamada adicional pequena à mesma LLM (máximo de 100 tokens e timeout de 12 segundos). Uma falha nessa chamada não coloca o provedor em cooldown, para não bloquear logo em seguida a resposta principal; o bot usa uma reação local de reserva e continua o fluxo. A intenção de figurinha em linguagem natural, por outro lado, depende da classificação da LLM; as frases explícitas antigas continuam reconhecidas pelo fallback textual.

## Arquivos modificados

- `package.json` e `package-lock.json`: versão 1.2.0; nenhuma dependência nova.
- `scripts/check-deps.js`: inclui requisitos de FFmpeg/FFprobe já necessários às figurinhas sonoras.
- `scripts/patch-baileys-sound-sticker.js`: patch local/versionado do schema usado pelo recurso de figurinha sonora.
- `src/core/brain.js`: classificador compacto de intenção e reação usando o LLM atual.
- `src/core/llm.js`: timeout individual para a classificação e opção para não colocar o provedor em cooldown em uma falha apenas classificatória, sem alterar a política padrão dos demais pedidos.
- `src/whatsapp/handler.js`: sequência emoji enviado → reação WhatsApp → processamento/resposta; uso da intenção classificada para figurinhas sonoras.
- `src/whatsapp/connection.js`: permite as reações da lista da LLM e mensagens emoji citadas.
- `src/whatsapp/normalize.js`: mantém o objeto bruto da mensagem em memória para responder citando a mensagem original.
- `src/whatsapp/sound-sticker.js` e `src/whatsapp/sound-sticker-proto.js`: implementação da figurinha sonora da atualização anterior.
- testes relacionados à conexão, handler, normalização, cliente LLM e figurinhas sonoras (`tests/connection.test.mjs`, `tests/handler.test.mjs`, `tests/llm.test.mjs`, `tests/normalize.test.mjs`, `tests/sound-sticker-proto.test.mjs`, `tests/sound-sticker.test.mjs`).

## Instalação por sobreposição em `~/jarvis`

O ZIP contém somente arquivos de código/teste/documentação que precisam ser criados ou substituídos. Não contém `.env`, `auth/`, bancos de dados, memória privada, logs, `node_modules` ou outros dados pessoais. A extração/cópia não apaga arquivos que não estejam no ZIP.

1. Pare o J.A.R.V.I.S. com `CTRL+C` no terminal onde ele está rodando.
2. Faça backup:

```bash
STAMP="$(date +%Y%m%d-%H%M%S)"
tar -czf "$HOME/jarvis-backup-$STAMP.tar.gz" -C "$HOME" jarvis
chmod 600 "$HOME/jarvis-backup-$STAMP.tar.gz"
tar -tzf "$HOME/jarvis-backup-$STAMP.tar.gz" >/dev/null && echo "Backup OK: $HOME/jarvis-backup-$STAMP.tar.gz"
```

3. Baixe `JARVIS-1.2.0-INTENCAO-NATURAL-EMOJI.zip` para `/sdcard/Download` e extraia em pasta temporária:

```bash
termux-setup-storage
mkdir -p "$HOME/jarvis-update-1.2.0"
unzip -o "/sdcard/Download/JARVIS-1.2.0-INTENCAO-NATURAL-EMOJI.zip" -d "$HOME/jarvis-update-1.2.0"
test -f "$HOME/jarvis-update-1.2.0/jarvis/package.json" && echo "Pacote extraído."
```

4. Aplique a sobreposição sem apagar a instalação existente:

```bash
cp -a "$HOME/jarvis-update-1.2.0/jarvis/." "$HOME/jarvis/"
```

5. Aplique/verifique o patch local do Baileys e as dependências:

```bash
cd "$HOME/jarvis"
node --version
node scripts/patch-baileys-sound-sticker.js
npm install --omit=dev --no-audit --no-fund
npm run check
```

6. Execute testes principais:

```bash
cd "$HOME/jarvis"
node --no-warnings --test --test-force-exit --test-concurrency=1 tests/handler.test.mjs tests/connection.test.mjs tests/llm.test.mjs
```

7. Inicie como antes:

```bash
bash "$HOME/iniciar-jarvis.sh"
```

O ZIP não altera `~/iniciar-jarvis.sh`, `.env`, autenticação ou banco de dados.

## Testes executados no ambiente de desenvolvimento

- 141 testes aprovados, 0 reprovados e 0 ignorados, executados por arquivo/suíte.
- `npm run check`: dependências obrigatórias, Node, FFmpeg, FFprobe, libwebp e libopus identificados.
- Testes específicos confirmaram que o emoji é enviado antes da reação e da resposta textual, que o mesmo emoji é usado no envio e reação, que a resposta pode citar a mensagem original e que uma frase natural sem o comando literal aciona a criação de figurinha sonora.
- Envio real com conta WhatsApp não foi realizado.
- A FreeLLMAPI real não estava respondendo no ambiente de teste (`127.0.0.1:3001/v1`); a integração foi validada com cliente LLM simulado. O funcionamento em tempo real depende de a FreeLLMAPI estar iniciada e acessível no Termux.

## Rollback

Use o backup criado antes da atualização. Pare o bot e restaure a pasta completa:

```bash
# Substitua pelo nome exato do backup criado na instalação.
BACKUP="$HOME/jarvis-backup-AAAAMMDD-HHMMSS.tar.gz"
test -s "$BACKUP" || { echo "Backup não encontrado"; exit 1; }

mv "$HOME/jarvis" "$HOME/jarvis-com-falha-$(date +%Y%m%d-%H%M%S)"
tar -xzf "$BACKUP" -C "$HOME"
bash "$HOME/iniciar-jarvis.sh"
```

O rollback acima substitui a pasta `~/jarvis` pela cópia do backup. A pasta com falha é mantida renomeada para recuperação posterior; não a apague até confirmar que o J.A.R.V.I.S. voltou a funcionar.
