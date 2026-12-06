# Segurança do J.A.R.V.I.S.

## Nunca publique
- `.env`, tokens, chaves de API, cookies ou arquivos de credenciais;
- `auth/` e qualquer arquivo de sessão/pareamento do WhatsApp;
- `data/`, bancos SQLite, dumps, `memory/`, logs e backups;
- `config/providers.json` (use `config/providers.example.json`);
- certificados e chaves privadas, como `.pem`, `.key`, `.p12`, `.pfx`, `.keystore` ou `.jks`;
- arquivos locais de autenticação de ferramentas, como `.npmrc` com tokens.

O arquivo `.gitignore` cobre os principais formatos locais, mas não substitui uma revisão antes de cada publicação.

## Privacidade do histórico Git
Commits podem expor o e-mail configurado no Git, mesmo quando nenhum arquivo contém esse endereço. Para novos commits, considere usar o endereço privado `noreply` fornecido em GitHub > Settings > Emails. Alterar a configuração não remove e-mails já registrados em commits antigos; reescrever o histórico exige cuidado e pode afetar clones existentes.

## Relatar vulnerabilidades
Não publique credenciais ou detalhes exploráveis em issues públicas. Entre em contato privadamente com o mantenedor pelo canal indicado no perfil oficial do projeto.

## Recomendações para mantenedores
1. Ative Secret Scanning e Push Protection nas configurações do GitHub, quando disponíveis.
2. Revise cada diff antes de `git push`.
3. Instale Gitleaks e execute `gitleaks dir --redact .` antes do primeiro commit e `gitleaks git --redact .` antes de publicar o histórico.
4. Faça varredura de segredos localmente e no CI antes de cada release.
5. Se uma credencial for exposta, revogue-a/rotacione-a imediatamente; apagar o arquivo do commit mais recente não remove cópias do histórico.
6. Não armazene chaves compartilhadas no código. Cada instalação deve usar credenciais próprias.
7. Proteja a conta GitHub com autenticação de dois fatores e mantenha os códigos de recuperação offline.

## Atualizações
O comando `npm run update` usa Git e fast-forward only. Ele cancela a atualização quando detecta alterações no working tree. Dados ignorados pelo Git — `.env`, `auth/`, `data/`, `memory/` e `config/providers.json` — não são substituídos pelo pull. O atualizador pede confirmação e cria backup local antes de aplicar a atualização. Faça backup próprio desses dados antes de qualquer manutenção.
