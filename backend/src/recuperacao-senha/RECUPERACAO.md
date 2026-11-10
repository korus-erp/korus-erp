# Recuperação de senha — Issue #86

Referências: Documento 02 RF-019–035, RN-019–036, RNF-010–017, CA-09–18;
Documento 03 §6. Dependência #83 integrada em `b8992d4`.

## Compatibilidade e decisões autorizadas

A inspeção encontrou convite/ativação operacional já integrados na #83, inclusive
fila durável, SMTP persistido, `/ativar`, senha scrypt, uso único, validade de 24 h
e cinco tentativas/minuto/IP. A recuperação não tinha backend e os formulários
informavam indisponibilidade. Esta issue reutiliza os componentes existentes.

O responsável aprovou nesta conversa, em 09/11/2026, a tabela específica com RLS,
os testes HTTP/PostgreSQL e de formulários e os parâmetros da recuperação:

- link de uso único válido por 30 minutos desde a reserva da entrega;
- senha de 8–36 caracteres, com ao menos uma letra Unicode e um dígito ASCII,
  sem aparar nem restringir caracteres especiais;
- cinco solicitações/minuto/IP e cinco redefinições/minuto/IP, em janelas distintas;
- no máximo um envio/minuto/conta, inclusive reemissões e novas tentativas.

Isso define somente os parâmetros desta entrega. P-06/DC-07 não é declarada
integralmente resolvida: rate limit/lockout do login, proteção distribuída na
borda, proxies confiáveis e revisão dos parâmetros no ambiente de produção
continuam sujeitos à definição/revisão antes da liberação. Não há MFA nem senha padrão.

## Contratos públicos

| Rota | Corpo | Sucesso |
|---|---|---|
| `POST /auth/recuperacao` | `{ email }` | 202 `{ estado: "RECEBIDO" }` |
| `POST /auth/redefinicao` | `{ token, senha }` | 200 `{ estado: "REDEFINIDA" }` |

Campos extras são rejeitados. E-mail é aparado, mantendo a igualdade exata global
existente. A resposta 202 é idêntica para conta inexistente, pendente, bloqueada,
desabilitada ou com empresa/filial indisponível e não confirma envio de e-mail.
O SMTP ocorre em processamento periódico separado, sem retardar seletivamente
a resposta HTTP. Falhas ao persistir a solicitação revertem a transação e mantêm
o recibo 202 neutro, com diagnóstico técnico sem e-mail; isso evita revelar
existência de conta por falhas de auditoria ou contenção específicas do alvo.
Indisponibilidade do limitador anterior ao lookup e falhas na redefinição usam
503 genérico; limite usa 429 e
link inválido/expirado/consumido ou senha inválida usa 400. Sem cookies ou sessão
criada por esses endpoints. Respostas usam `Cache-Control: no-store`.

## Segurança, persistência e entrega

`recuperacoes_senha` mantém uma intenção por usuário e estados `SOLICITADO`,
`PROCESSANDO`, `ENVIADO`, `CONSUMIDO`. Todas as mutações e seus eventos de auditoria
compartilham transação. A API runtime não possui DML/leitura direta: usa funções
fixas `SECURITY DEFINER`, proprietário migrador, RLS forçado, nomes qualificados,
`search_path` fixo e `EXECUTE` restrito. A fronteira pré-tenant é a mesma adotada
na autenticação/convites; não aceita IDs de empresa/filial do cliente nem fornece
consultas genéricas. Credencial SQL runtime comprometida permanece uma fronteira
de confiança do backend, como no contrato de autenticação existente.

O token aleatório de 32 bytes fica somente em memória no emissor e no fragmento
do link recebido por e-mail. Apenas SHA-256 vai ao banco. O frontend lê o fragmento,
envia token e senha apenas no corpo POST, não persiste segredos e limpa o fragmento
ao concluir. `/nova-senha` desabilita indexação e envia política `no-referrer`.

O processador inicia com a API, verifica a fila a cada cinco segundos, reserva
com lease de cinco minutos e `SKIP LOCKED`, e usa o SMTP atual via
`SmtpConfigurationService`/`SmtpTransport`: mesmas proteções DNS/SSRF, TLS e prazos.
O endereço `/nova-senha` é irmão de `/ativar`, derivado da URL configurada em
`CONVITE_ACTIVATION_URL`; `KORUS_PUBLIC_BACKEND_URL` continua a URL pública da API.
Falha SMTP mantém intenção recuperável, invalida o token daquela tentativa e
aguarda um minuto. Interrupção após aceite externo pode causar reenvio após o
lease: a próxima reserva troca o hash e invalida o link anterior. Não se promete
entrega exatamente uma vez. `ENVIADO` só é gravado após confirmação SMTP.

O banco revalida conta, credencial, empresa e filial na solicitação, na reserva e
na redefinição. Bloqueia usuário e estados empresariais até o commit; contenção
na ordem de locks de comandos administrativos falha de forma fechada, sem espera
circular. Alterações de e-mail, perfil, vínculo, habilitação, estado, bloqueio de
empresa ou inativação de filial invalidam as intenções/links. Reativação não
restaura esses links. Uma redefinição consome o link, atualiza scrypt/versão da
credencial, revoga todas as sessões do usuário e audita atomicamente. A conta
continua com seus vínculos e estados; recuperação não ativa nem desbloqueia.

Cookies HttpOnly/Secure/SameSite=Lax e sessão única/inatividade de 15 minutos
continuam no módulo de autenticação. CSRF exige Origin explícito autorizado,
inclusive nas rotas públicas; CORS mantém a lista restrita. Requisições diretas
do navegador preservam o IP observado pela API, sem confiar em cabeçalho
encaminhado pelo cliente. Segredos, e-mails e respostas SMTP não são registrados.

## Validação local

1. Revisar esta migração e as configurações centrais existentes, sem expor segredos.
2. Em `backend/`, executar `npm run prisma:generate` e
   `npm run test:persistence:isolated`. O script usa PostgreSQL 18 descartável,
   migrações reais e roles separadas; não altera `korus_dev`.
3. Executar os scripts de testes, lint, typecheck e build de backend/frontend.
4. Para validar manualmente no ambiente autorizado, revisar/aplicar a migração
   com `npm run prisma:migrate:deploy`, iniciar API/frontend, solicitar o convite
   explicitamente após cadastrar o operacional e ativá-lo pelo e-mail recebido.
   Em `/recuperar-senha`, solicitar instruções e usar o link em `/nova-senha`.
   Confirmar senha anterior recusada e sessão anterior encerrada.

Os testes SMTP usam servidor TCP local e transporte Nodemailer real. Não comprovam
entrega em caixa externa ou configuração de produção. O registro dos resultados
executados acompanha a entrega; existência de testes não significa aprovação.

## Arquivos e evidências da entrega — 09/11/2026

- `backend/src/recuperacao-senha/`: controller, serviço, contrato/adaptador de
  persistência, processador SMTP, composição NestJS e este contrato.
- `backend/src/app.module.ts`: registro do módulo.
- `backend/prisma/schema.prisma` e
  `backend/prisma/migrations/20261109010000_recuperacao_senha/migration.sql`:
  intenção, funções restritas, RLS, auditoria e invalidação.
- `backend/src/generated/prisma/`: atualização do cliente já versionado neste
  repositório, gerada pelo script de build, incluindo o modelo `RecuperacaoSenha`.
- `backend/src/identidades/domain/senha.ts` e
  `backend/src/administradores/administradores.service.ts`: política de senha
  compartilhada, preservando a regra de ativação existente.
- `backend/test/operacionais.persistence.e2e-spec.ts`: cenários HTTP/PostgreSQL,
  falha/retomada SMTP TCP, expiração, concorrência, bloqueios, transferência,
  mudança/recriação de credencial, limites, CORS/CSRF, confidencialidade e rollback.
  Os demais fixtures que truncam usuários incluem somente a nova tabela na limpeza,
  necessária pela chave estrangeira; suas regras de teste não foram alteradas.
- `frontend/src/app/{recuperar-senha,nova-senha}/page.tsx`, componentes de
  recuperação/nova senha e `model/password-reset.ts`: integração, validação e
  feedback. `services/password-reset-service.ts` contém o transporte público.
- `frontend/src/features/session/components/password-reset.interaction.test.tsx`
  e `services/password-reset-service.test.mts`: testes de comportamento/transporte.
  Substituem o teste estrutural que exigia indisponibilidade das telas;
  `frontend/package.json` atualiza a entrada do teste no script existente.

A revisão em dois eixos comparou a árvore de trabalho ao commit `b8992d4`.
Standards: dois achados corrigidos (enumeração em falha de auditoria e invalidação
em recriação de credencial), nenhuma pendência. Spec: mensagem de e-mail corrigida,
nenhuma pendência. A duplicação da política de senha também foi removida.

Verificações executadas na versão final:

| Verificação | Resultado |
|---|---|
| Backend `npm test` | **aprovada** — 335 testes |
| Backend `npm run test:e2e` | **aprovada** — 32 testes HTTP/SMTP |
| Backend persistência operacional isolada | **aprovada** — 40 testes, migrações reais em PostgreSQL 18 |
| Backend `npm run test:persistence:isolated` completo | **aprovada** — 315 testes; um smoke de navegador opcional não executado |
| Frontend `npm test` | **aprovada** — 181 testes Node e 203 testes de interação |
| Backend/frontend `npm run lint`, `npm run typecheck`, `npm run build` | **aprovadas** |
| Backend `npm run prisma:validate` | **aprovada** |
| `git diff --check` | **aprovada** |
| SMTP externo, implantação e smoke opcional de navegador do catálogo | **não executados** |

As migrações foram aplicadas somente nos bancos descartáveis dos testes.
Não houve aplicação em `korus_dev`, instalação de dependências, alteração de
`.github/`, documentos normativos ou README, nem commit, push ou PR.
As alterações preexistentes em `frontend/next.config.ts` e
`frontend/package-lock.json` foram preservadas.
