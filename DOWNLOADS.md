# Sistema de downloads do J.A.R.V.I.S.

Pesquisa feita em 03/11/2026. Não consegui testar nenhum serviço ao vivo no ambiente de desenvolvimento (sem rede): o que está
marcado como **não verificado** deve ser conferido na sua máquina com `npm run probe` antes de confiar nele.

## Resultado da pesquisa (resumo)

| Solução | Limites / custo | Chave / cartão | Plataformas | Situação |
|---|---|---|---|---|
| **yt-dlp** (local) | sem cota; o limite real é o bloqueio das plataformas ao seu IP | nenhuma | YouTube, TikTok, Instagram e muitas outras; Kwai **não confirmado** | **Principal.** Quebra de tempos em tempos: atualize (`pip install -U yt-dlp`). O YouTube exige runtime JavaScript (o Node serve) |
| **cobalt** (instância própria) | sem cota externa; limite de taxa configurável | chave opcional | YouTube, TikTok, Instagram; sem Kwai na lista | Reserva opcional. A instância pública não é para uso de terceiros; o pacote oficial usa Docker (não roda direto no Termux) |
| **Vex API** | **não encontrei documentação oficial**; os "15/dia" são de uma sessão anterior, não confirmados | chave | YouTube, TikTok, Instagram (endpoints herdados do código antigo, **não verificados**) | Reserva opcional, só entra se `MEDIA_API_KEY` existir |
| TikWM | README de terceiro cita 5.000/dia e 1/s; sem doc oficial | não verificado | TikTok | Não implementado (sem endpoint comprovado) |
| RapidAPI (TikTok) | README de terceiro cita 150/mês | cadastro | TikTok | Descartado: cota baixa |
| Zyla Labs | páginas com limites contraditórios (teste de 50 chamadas vira cobrança) | cartão provável | YouTube, TikTok | Descartado |
| Apify | cobrança por resultado | conta paga | TikTok | Descartado |

Conclusão: **não existe API hospedada, gratuita, ilimitada e com documentação oficial** para essas plataformas. A melhor opção
gratuita é o yt-dlp local, com reservas opcionais.

## Como funciona

1. O usuário envia um link (1 ponto). O JARVIS só aceita domínios da lista (YouTube, TikTok, Instagram, Kwai e `DOWNLOAD_EXTRA_DOMAINS`).
2. O gerenciador consulta o yt-dlp e monta a ficha: título, autor, duração, prévia (imagem) e as opções que **existem de fato**
   (MP3, MP4 por altura). Opções acima do limite de tamanho conhecido são omitidas e avisadas.
3. O usuário responde `1`, `2`, `mp3`, `720p` ou `cancelar` (a escolha não gasta ponto; vale 5 min).
4. O arquivo é baixado numa pasta temporária, enviado e apagado. Se o provedor falhar, tenta o próximo (`DOWNLOAD_PROVIDERS`).
5. Se o yt-dlp não conseguir ler o link, mas houver um provedor de reserva, o JARVIS avisa que faltam detalhes e oferece só o que a reserva faz.
6. Se nada funcionar, o ponto é devolvido e o motivo aparece de forma clara.

A ferramenta `media_download` (IA) usa o mesmo módulo para pedidos por nome ("baixe a música X"): pesquisa no YouTube via yt-dlp.

## Instalação no Termux

```
pkg install python ffmpeg
pip install -U yt-dlp
cp .env.example .env   # ajuste se quiser; os padrões funcionam
npm run probe          # mostra o status dos provedores
npm run probe -- "https://www.youtube.com/watch?v=..." "https://vm.tiktok.com/..."   # lê a ficha de cada link
npm run probe -- --download "https://..."                                          # baixa a 1ª opção e mostra tempo/tamanho
```

Sem `ffmpeg`: não há MP3 (vira "áudio original") e só entram vídeos que já trazem áudio.
Com `YTDLP_COOKIES_FILE` você pode usar cookies da **sua própria** conta quando uma plataforma exigir login; nunca use credenciais de terceiros.

## Variáveis (`.env`)

`DOWNLOAD_PROVIDERS`, `YTDLP_PATH`, `YTDLP_JS_RUNTIME`, `YTDLP_COOKIES_FILE`, `DOWNLOAD_MAX_MB` (padrão 20), `DOWNLOAD_MAX_HEIGHT` (1080),
`DOWNLOAD_SESSION_MIN` (5), `DOWNLOAD_CONCURRENCY` (1), `DOWNLOAD_EXTRA_DOMAINS`, `COBALT_API_URL`, `COBALT_API_KEY`, `MEDIA_API_BASE_URL`, `MEDIA_API_KEY`.
Chaves ficam só no `.env`.

## Segurança

- Allowlist de domínios; links com credenciais, `file:`, IP local ou domínios parecidos (`youtube.com.evil.com`) são recusados.
- yt-dlp via `spawn` com argumentos em array, `--` antes da URL, `--ignore-config` e extrator genérico desligado (`--use-extractors default,-generic`).
- Provedores HTTP: bloqueio SSRF, HTTPS obrigatório, limite de bytes, redirecionamentos validados. A única exceção é a origem do **seu** `COBALT_API_URL`.
- Uma pasta temporária por download, apagada no final; restos com mais de 1 h são limpos ao iniciar. Um download por vez por padrão.
- Respeite direitos autorais e os termos das plataformas: use só conteúdo que você tem direito de salvar. Não há contorno de DRM nem acesso a conteúdo privado.

## Pontos não verificados

- Corpo do pedido do cobalt (`downloadMode`, `videoQuality`, `audioFormat`, cabeçalho `Api-Key`): segue a API v10 como conheço; confirme com `GET /` da sua instância.
- Endpoints e campos da Vex API: herdados do código antigo.
- Suporte do yt-dlp ao Kwai e comportamento do Instagram/TikTok no seu IP: dependem do momento; teste com `npm run probe`.
