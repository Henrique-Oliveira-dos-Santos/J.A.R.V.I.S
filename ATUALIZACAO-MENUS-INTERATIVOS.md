# Atualização — menus interativos e canal oficial

## O que mudou

- A lista de qualidade passou a usar `interactiveMessage.nativeFlowMessage` com `single_select` (Baileys `7.0.0-rc14`). O botão exibido é **📋 Ver lista**.
- Cada linha é gerada somente a partir de `info.options` devolvido pelos provedores. A descrição mostra formato, resolução e tamanho apenas quando os dados existem.
- A lista inclui a ação **Cancelar seleção**. A resposta Native Flow é normalizada para o ID `jarvis:dl:<id>` e roteada pela sessão já existente no `DownloadManager`.
- Seleção, cancelamento e re-tentativa de qualidade não consomem pontos adicionais. A sessão fica bloqueada durante download/envio, para impedir dois downloads por toques repetidos, e só é encerrada depois da tentativa de entrega. Falha de tamanho mantém a sessão disponível para escolher uma qualidade menor.
- Mensagens de texto do J.A.R.V.I.S. podem incluir o CTA **📢 Acessar canal oficial** no mesmo envio. A lista de qualidades inclui esse CTA quando a URL está configurada.
- `CHANNEL_URL` agora é opcional e vem exclusivamente do `.env`. Não há URL de canal embutida no código. Se o menu nativo for rejeitado por incompatibilidade, há fallback textual com as qualidades disponíveis; erros de rede ambíguos não geram reenvio automático para evitar duplicidade.

## Arquivos modificados

- `src/config.js` — remove o destino fixo do canal e valida `CHANNEL_URL`.
- `src/whatsapp/connection.js` — CTA URL Native Flow, menu `single_select`, detalhes das opções e fallback textual controlado.
- `src/whatsapp/normalize.js` — reconhece `interactiveResponseMessage`, `listResponseMessage`, botões e respostas de template.
- `src/whatsapp/handler.js` — trata ID de escolha/cancelamento e evita repetição durante a entrega.
- `src/downloads/manager.js` — ficha sem instrução obrigatória de digitar números e sessão protegida até a conclusão da entrega.
- `.env.example`, `README.md`, `ATUALIZACAO_JARVIS.md` — documentação de configuração e comportamento.
- `tests/connection.test.mjs`, `tests/normalize.test.mjs`, `tests/downloads.test.mjs`, `tests/handler.test.mjs` — regressão e novos testes controlados.

## Configuração necessária

No `.env` que já existe no seu Termux, adicione ou confira:

```dotenv
CHANNEL_URL=https://whatsapp.com/channel/SEU_ID_REAL
```

Substitua pelo endereço real do canal. O `.env` usado no aparelho não é alterado por esta atualização.

## Validação

`npm test` passou com **118 testes, 0 falhas**. A suíte exercita o payload Native Flow, o parser das respostas simuladas, cancelamento, sessão bloqueada durante o envio, pontos, fallback e prevenção de reenvio após erro de rede. Os testes de conexão usam um Baileys falso e **não provam que o WhatsApp real exibirá os botões**. É necessário validar no aparelho com a conta vinculada.

## Atualização no Termux

Depois de extrair o ZIP atualizado para uma pasta de backup, copie os arquivos da atualização para o diretório do projeto sem substituir `auth/`, `data/`, `.env` ou `memory/`. Em seguida execute `npm test` e `npm start`.
