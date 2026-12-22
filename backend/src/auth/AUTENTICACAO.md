# Autenticação e sessões — Sprint 01

O histórico da Sprint 01 e a auditoria MVP-03A permanecem abaixo. Para o login
vigente após a #71, aplica-se o [contrato MVP-03B](#implementação-mvp-03b--issue-71-11122026).

## Contrato HTTP

- `POST /auth/login`: JSON `{ "email": "...", "senha": "..." }`; sucesso 200 com `usuarioId`, `perfil`, `empresaId`, `filialId` e cookie. Campos adicionais são rejeitados (400). E-mail é aparado, sem alterar a comparação exata já usada pela identidade existente.
- `GET /auth/session`: protegido por `SessionGuard`; retorna os identificadores validados e `nome`, obtido do cadastro do próprio usuário (200). Para Administrador e Operacional também inclui a apresentação empresarial já autorizada (`empresaNomeFantasia` e `filiaisAtivas`). O nome serve apenas para apresentação. `capacidades` contém os códigos da fotografia da sessão. Super Admin recebe `[]`. Respostas de sessão usam `no-store` e o corpo exclui identificador interno, hash e token.
- `POST /auth/logout`: valida e revoga atomicamente; sucesso 204. Cookie ausente, inválido, revogado ou expirado retorna 401. Toda chamada de logout remove o cookie; repetições não alteram o histórico nem restauram acesso.
- Falhas de login, incluindo estado/vínculo não permitido, usam o mesmo 401. O serviço lança `E-mail ou senha inválidos.`, mas o filtro global vigente publica `Autenticação necessária ou inválida.` no envelope `{ statusCode, code, message, requestId }`. Indisponibilidade de persistência retorna 503 sem SQL, parâmetros ou detalhes internos. O BFF traduz 401 para `INVALID_CREDENTIALS` e o formulário apresenta `E-mail ou senha inválidos.`.
- `SessionGuard` autentica e revalida conta, perfil, empresa e filial operacional. Endpoints de negócio continuam responsáveis pela autorização do caso de uso. `identidade.empresaId` é a fonte confiável para `TenantTransactionExecutor`, que aplica RLS na mesma transação/conexão. Super Admin recebe empresa/filial nulas; autenticar não lhe concede acesso operacional.

## Fotografia modular — Issue #138

Os caminhos com e sem rate limit convergem em `korus_auth_login`. O login
valida usuário, revisão de credencial e vínculos. Mantém a trava compartilhada
sobre empresa e filial ativa quando aplicável, depois sobre a linha de
configuração modular. O ajuste administrativo usa trava exclusiva nessa
última linha. A captura copia a versão e os códigos habilitados na transação
que revoga a sessão anterior, cria a nova sessão e registra LOGIN. Configuração
ausente ou inválida causa rollback e 503. Uma fotografia com versão e nenhum
código é válida. Alterações comerciais afetam somente os próximos logins.

`korus_auth_validar_com_fotografia` reaproveita a validação do token e a
renovação de atividade. A aplicação transporta a referência interna da sessão
no contexto autorizado, com projeção explícita em `GET /auth/session`.
Uma visita a outra filial autorizada preserva a fotografia.

A migration `20261222020000_fotografia_modular_sessao` revoga sessões de tenant
anteriores à captura uma única vez. Preserva registros históricos e sessões
globais, e exige novo login dos tenants no corte. Validar a ordem de migração
com `npm run test:persistence:isolated -- --modulos-migration-proof`.
Na implantação futura, coordenar o binário e a migration em uma janela.
Corrigir incompatibilidades por migration de avanço. Na recuperação, manter
fechadas as superfícies que perderiam a verificação modular.

### Contrato para operações de tenant

No callback de `prismaTransactionOperation((tx, modulos) => ...)` entregue
ao `AuthorizedTenantTransactionExecutor`, verificar permissões de perfil,
filial e recurso aplicáveis antes de consultar `modulos.exigirCapacidade(codigo)`.
Use `modulos.possuiCapacidade(codigo)` para projeções opcionais. Ambos revalidam
o escopo e a sessão exata na mesma transação, a partir da fotografia persistida.
`MODULE_DISABLED` indica capacidade ausente em sessão e escopo válidos.
Contexto inválido resulta na negação geral de autorização. Use a API dentro
do callback e antes do efeito protegido. Operações de leitura suportam
`READ ONLY` sem escrita ou lock de linha. Em escrita, a verificação mantém
travas de usuário, empresa, filial e sessão até o commit. As políticas RLS e as
permissões do módulo proprietário continuam vigentes.

A configuração administrativa atual de White-label é consultada no contexto
global do alvo já autorizado. Para serializar com o PATCH modular, ambas as
operações adquirem a trava da empresa antes da trava da configuração.
A apresentação de tenant usará a fotografia da
sessão quando integrada. Links públicos terão verificação própria.

## Credenciais, token e ciclo de vida

A decisão desta issue preserva integralmente scrypt e seu formato existente. E-mail inexistente executa a verificação scrypt com um hash fictício de mesmo formato, sem criar conta. Não há política nova de senha, conversão ou segundo algoritmo.

O token é produzido por `randomBytes(32)` e codificado em base64url. Somente SHA-256 do token chega ao PostgreSQL. O valor bruto vai exclusivamente no cookie HttpOnly. Não usar token em URL, corpo de resposta, logs ou auditoria.

`sessoes` mantém usuário, hash, criação, atividade e revogação. Novo login revoga todas as sessões anteriores não revogadas e insere a nova na mesma transação. A atividade é atualizada em toda validação válida, sem throttling. O PostgreSQL lê `clock_timestamp()` depois de obter o lock: ao atingir exatamente 15 minutos (`last_activity_at <= agora - interval '15 minutes'`), grava revogação sem renovar atividade. Atualizações usam `greatest` para não retroceder. Sessões antigas não são apagadas. Logout também renova a atividade da requisição válida e revoga atomicamente.

Triggers revogam sessões em alterações de estado/habilitação/perfil/vínculo do usuário, bloqueio de empresa e inativação de filial operacional. Isso impede que bloquear e reativar entre duas requisições restaure a sessão. Não são criados endpoints de bloqueio ou transferência nesta issue. Eventos mínimos `LOGIN` e `LOGOUT` são persistidos na mesma transação em `eventos_autenticacao`, contendo apenas ator, ação e horário; a API não possui leitura/escrita direta nessa tabela. Isso atende ao registro de login sem antecipar UI, retenção ou um módulo completo de auditoria.

## Fronteira pré-tenant e limites

As políticas RLS existentes não são alteradas. O runtime continua `NOBYPASSRLS`, sem credencial de migrador na API. A migration cria funções SQL de autenticação `SECURITY DEFINER`, pertencentes ao migrador e executadas sob suas políticas explícitas existentes, inclusive com `FORCE RLS`:

1. `korus_auth_credencial(email)`: igualdade exata por e-mail global único; retorna somente ID, hash, algoritmo e versão opaca para verificação interna no backend.
2. `korus_auth_login(usuario, versao_verificada, token_hash)`: após a verificação scrypt no serviço, bloqueia a linha do usuário, confere e bloqueia a versão da credencial, revalida estados/vínculos e substitui a sessão. O hash de senha não é parâmetro dessa função.
3. `korus_auth_validar(token_hash, logout)`: identifica uma sessão pelo hash, bloqueia o usuário e revalida estado, vínculo, expiração e revogação. Retorna apenas os identificadores/perfil autorizados.
4. `korus_auth_validar_com_nome(token_hash, logout)`: projeção usada pelo repositório de sessão, adicionada pela migration `20261117010000_nome_usuario_sessao`. Executa a validação anterior uma única vez e acrescenta o nome somente da identidade validada. Não aceita ID arbitrário de usuário; preserva revogação, atividade, locks e auditoria da função original.

Todos os objetos são qualificados, `search_path` é fixo (`pg_catalog, pg_temp`), não existe SQL dinâmico, parâmetro de tenant nem consulta genérica. `EXECUTE` de `PUBLIC` é removido na própria transação de criação. Apenas essas funções recebem execução pelo runtime. O helper de identidade e a função de trigger não são executáveis pelo runtime. As novas tabelas têm RLS forçado e nenhum privilégio direto para runtime.

Essa é uma fronteira de confiança do backend: quem comprometer a credencial SQL do runtime poderá chamar as funções de autenticação e obter credenciais por e-mail exato. A verificação scrypt ocorre no serviço, não no PostgreSQL. Não se trata de proteção contra comprometimento integral do processo/credencial da API; não exponha essas funções por uma API SQL ou endpoint genérico. Elas não retornam cadastros de filiais, dados operacionais nem listagens entre tenants. Consultas normais continuam dependentes de tenant confiável e RLS.

### Proteção contra troca de credencial durante o login

A migration corretiva `20260927020000_harden_login_credential_revision` preserva hashes scrypt e acrescenta `usuario_credenciais.versao`, UUID gerado pelo banco, independente de senha/hash. Um trigger renova essa versão em todo INSERT/UPDATE, inclusive SQL direto, ignorando uma versão fornecida pelo escritor. Restaurar o mesmo hash ou excluir/reinserir a credencial não restaura a versão antiga. Não se usa timestamp, `xmin` nem derivação do hash como comprovante.

Antes, `senha_hash` era retransmitido como parâmetro SQL para comparar com a credencial vigente. Agora o serviço entrega ao repositório de criação apenas `{ usuarioId, versao }` e o hash do token. A função antiga `(UUID, TEXT, TEXT)` é removida; a assinatura nova é `(UUID, UUID, TEXT)`. O hash sai do PostgreSQL somente para a verificação scrypt em Node; nunca volta pelo caminho de criação de sessão, inclusive nos parâmetros de query registrados pelo Prisma.

Na transação de criação, a credencial deve manter a versão lida antes da verificação. O `SELECT ... FOR SHARE` combina comparação de versão com lock da linha até o commit. Se uma alteração concorrente vencer, a condição é reavaliada após a espera e a versão antiga é rejeitada sem criar sessão. Se o login vencer, o escritor aguarda o commit: não existe intervalo desprotegido entre a conferência e a criação da sessão. O lock do usuário e o índice de sessão única continuam vigentes. A verificação scrypt fica fora dessa transação; não é movida para SQL e não mantém locks durante seu custo computacional.

Essa alternativa introduz apenas uma revisão não secreta e seu trigger. Manter uma transação aberta durante scrypt prolongaria locks; usar `atualizada_em` dependeria dos escritores e da precisão temporal. A versão gerada pelo banco evita essas dependências e não retransmite material derivado de senha.

## Concorrência

Login, validação e revogação começam pelo lock `FOR UPDATE` na linha do usuário; o login também bloqueia a credencial com `FOR SHARE` antes de modificar sessões. Logins de pessoas diferentes não compartilham lock global. Um índice único parcial em `usuario_id WHERE revoked_at IS NULL` impede duas sessões não revogadas inclusive se outro escritor contornar o serviço. Uma sessão expirada ainda não observada ocupa a posição até o próximo login revogá-la; o predicado não depende do relógio nem impede histórico revogado.

Os testes disparam dois logins HTTP simultâneos, mantêm o usuário bloqueado até observar dois PIDs do runtime aguardando no PostgreSQL, liberam o lock e verificam duas respostas, duas linhas históricas, apenas uma não revogada e somente um token aceito. Há casos para os três perfis e para usuários distintos.

Os testes da correção também trocam a credencial depois de observar o login aguardando no banco (portanto depois da verificação Node), comprovam rejeição da versão antiga, lock da credencial até commit e ausência do hash em eventos reais de query do Prisma e logs HTTP. Para o limite temporal, o fixture de PostgreSQL descartável usa o migrador para substituir somente a amostra do relógio no corpo obtido por `pg_get_functiondef`, mantendo a condição de produção intacta e restaurando a função em `finally`. Casos de 899.999, 900.000 e 900.001 milissegundos não dependem da velocidade da máquina. Não há parâmetro, GUC ou função de relógio controlável pelo runtime em produção.

## Cookie, CORS e CSRF

Cookie `korus_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`, sem `Domain`. `Secure` é obrigatório com `NODE_ENV=production`, HTTPS direto ou `AUTH_COOKIE_SECURE=true`. Em terminação TLS por proxy, configure produção/Secure explicitamente; não se confia em `X-Forwarded-Proto` arbitrário.

`AUTH_TRUSTED_ORIGINS` recebe origens completas separadas por vírgula, por exemplo **somente em desenvolvimento** `http://localhost:3001`. Não há domínio padrão de produção. Wildcards, caminhos, credenciais na URL e origem `null` são rejeitados. Produção exige lista não vazia de origens HTTPS.

Toda requisição mutável exige `Origin` exato da lista, incluindo login contra login-CSRF. Origin ausente também é rejeitado: clientes CLI devem enviá-lo explicitamente. CORS só libera origens configuradas com credenciais e cabeçalho `Content-Type`. Ausência de configuração fecha operações mutáveis. GETs autenticados apenas consultam identidade e renovam atividade; não executam operações de negócio.

Inspeção histórica da Sprint 01: o frontend então usava dados locais, sem proxy API integrado. O estado posterior observado em 05/12/2026 inclui o BFF Next.js de login descrito na auditoria abaixo. Deployment deve configurar URLs, HTTPS e origens reais; frontend cross-origin **same-site** precisa `credentials: 'include'`. Se o deployment for cross-site, esta entrega não define política para isso: `Lax` não deve ser trocado silenciosamente por `None`; será necessária decisão explícita sobre CSRF/cookies.

## Rastreabilidade e verificação

RF-019, RF-022–026, RF-030–035; RN-021–026, RN-029–034, RN-037–039; RNF-010–012, RNF-015–017; CA-10–13, CA-16–18. RF-173/RN-215/CA-93 fundamentam o registro de login. Convites, reset, gerenciamento de sessões alheias e UI não integram esta issue.

No diretório `backend`, executar `npm test`, `npm run test:e2e`, `npm run test:persistence:isolated`, `npm run lint`, `npm run typecheck`, `npm run build` e `npm run prisma:validate`. A suíte isolada usa Docker/PostgreSQL 18, roles separadas, migrations reais em banco vazio e remove apenas seu contêiner/volume descartáveis ao terminar. `git diff --check` verifica o diff. Os testes não usam SQLite para comprovar persistência ou concorrência.

Para usar localmente: configurar o `.env` único da raiz com DATABASE_URL de runtime, MIGRATION_DATABASE_URL de migrador e origens explícitas; aplicar `npm run prisma:migrate:deploy`; iniciar a API. É necessária uma conta previamente habilitada com credencial scrypt: esta issue não cria credenciais de acesso padrão nem fluxo de ativação. Políticas de senha/rate limit/lockout e deployment permaneceram fora das decisões da Sprint 01; a política posterior de rate limit de login está formalizada em LOGIN-RL-01, sem implementação nesta MVP-03A.

## Auditoria MVP-03A — 05/12/2026

### A. Resumo executivo e alcance

Inspeção estática direcionada de código, migrations, contratos e pacote candidato de deploy na branch `feat/issue-66-os-attachments`, HEAD `789f5ad`, origin `https://github.com/korus-erp/korus-erp.git`. Sem execução de autenticações, acesso ao banco/produção ou ataques. Não há limitador de tentativas aplicado a `POST /auth/login` no código auditado. Há proteção Origin/CORS, validação estrutural e limites HTTP de transporte, que não limitam frequência. Não é possível excluir regras externas não versionadas.

A política aprovada por Matheus Pereira da Silva (@omaatheus) em 05/12/2026 é compatível com a arquitetura em inspeção estática. Sua fonte normativa é o [Documento 02 v1.6, LOGIN-RL-01](../../../docs/requisitos/02-catalogo-de-requisitos.md#adendo-normativo-login-rl-01--rate-limit-de-login-mvp-03a-05122026); meios técnicos no [Documento 03 v1.9, §§6.1, 7.1, 10.1, 11.1 e 12.1](../../../docs/arquitetura/03-arquitetura-tecnica-v1.4.md#61-login-rl-01--identidade-e-topologia-confiável-mvp-03a). Não se duplicam os parâmetros normativos neste contrato. Revisão cruzada de Pedro Hayashida (@Hayasshida) prevista, sem aceite presumido. P-06/DC-07 parcialmente resolvidas apenas no recorte especificado. Não há implementação ou homologação atestada.

**Fluxo atual do login:**

1. Navegador valida campos e envia um POST ao BFF `/api/auth/login`. O relay verifica Origin igual à própria origem e Content-Type JSON; resolve `KORUS_BACKEND_URL`; faz um único fetch com timeout de cinco segundos, sem retentativa explícita, encaminhando somente Content-Type, Origin e corpo. Não encaminha IP nem autentica o serviço por segredo.
2. Fastify é criado sem `trustProxy` explícito. Hook de autenticação exige Origin exata em `AUTH_TRUSTED_ORIGINS` nas mutações, inclusive login. CORS restringe origens/credenciais/Content-Type. Hook de anexos não fornece limite de login. Origin é proteção de navegador, não prova de serviço autenticado.
3. `AuthController.login` aceita objeto com somente e-mail/senha string não vazios; aplica `trim()` ao e-mail. Não há DTO de classe, regex completa ou tamanho específico de e-mail/senha nessa rota. O formulário valida formato básico de e-mail. Não impor nova política de identidade por esta auditoria.
4. `AuthService.login` busca credencial via `korus_auth_credencial(email)` em transação curta; igualdade exata global. Verifica scrypt fora da transação; conta ausente usa hash fictício do mesmo formato. Contas desativadas/bloqueadas com credencial ainda passam pelo scrypt; só depois da senha válida a criação de sessão revalida estado/vínculos no SQL. Senha inválida, conta ausente ou inelegível retornam o mesmo 401 público.
5. Senha válida gera token aleatório de 32 bytes; somente seu SHA-256 segue para `korus_auth_login`, com UUID de revisão da credencial. SQL bloqueia usuário/credencial, verifica versão e identidade elegível, revoga sessões anteriores, cria nova e grava LOGIN atomicamente. Índice parcial mantém uma sessão não revogada; validação usa relógio PostgreSQL após lock e expira em 15 minutos de inatividade. Rate limit futuro não substitui essas garantias.
6. Sucesso retorna identidade e cookie HttpOnly/Secure conforme ambiente/protocolo, SameSite=Lax e `no-store`. Erros passam pelo filtro público. BFF mantém 400/401 com códigos próprios, converte demais falhas em 503 e descarta corpo/cabeçalhos de erro do backend. Cliente/formulário não interpretam 429 ou Retry-After hoje.

### B. Achados e encaminhamento

Linhas referem-se aos arquivos executáveis inspecionados no HEAD informado; nenhum deles foi modificado por esta tarefa. Severidade considera o impacto do achado estático, distinguindo lacuna confirmada de risco condicionado. Não foi confirmada vulnerabilidade CRÍTICA.

| ID / severidade | Arquivo e linhas / evidência | Impacto | Recomendação / destino |
|---|---|---|---|
| RL-A01 — ALTA | [auth.controller.ts](auth.controller.ts#L25), linhas 25–50; [auth.service.ts](auth.service.ts#L38), 38–60; [bootstrap.ts](../bootstrap.ts#L20), 20–28; [auth-http.ts](auth-http.ts#L24), 24–56. Não há admissão de frequência antes de lookup/scrypt; módulo/bootstrap não registram throttler de login. | Tentativas repetidas alcançam banco/scrypt, inclusive contas inexistentes; expõe a força bruta e consumo de recursos sem a política aprovada. Ausência na borda de produção não comprovada. | Inserir admissão na aplicação antes de `repository.credencial`, após validação/origem confiável; MVP-03B #71. |
| RL-A02 — ALTA | [login-relay.ts](../../../frontend/src/features/session/services/login-relay.ts#L34), 34–45, encaminha só Content-Type/Origin; [bootstrap.ts](../bootstrap.ts#L23), 23, sem trustProxy. | Não existe transporte autenticado de IP de usuário pelo BFF; confiar em cabeçalhos novos sem autenticação permitiria fraude, usar socket atual como cliente agruparia usuários atrás de relay/proxy. Risco de implantação, não spoofing explorado nesta auditoria. | Construir contrato BFF autenticado e sanitização no ingresso; validar origem antes de contabilizar; #71, dependente de evidências de infraestrutura. |
| RL-A03 — MÉDIA | [login-relay.ts](../../../frontend/src/features/session/services/login-relay.ts#L50), 50–54; [login-service.ts](../../../frontend/src/features/session/services/login-service.ts#L47), 47–49; [login-form.tsx](../../../frontend/src/features/session/components/login-form.tsx#L17), 17–25. 429 seria convertido em 503 genérico; não se lê Retry-After. | Perda de semântica e do tempo de liberação, dificultando feedback e podendo induzir novas tentativas manuais. | Preservar 429/503/cabeçalhos e erro seguro no formulário, sem toast/retry automático; #71. |
| RL-A04 — MÉDIA | [http-error-response.ts](../common/errors/http-error-response.ts#L25), 25–58; [application-exception.filter.ts](../common/errors/application-exception.filter.ts#L53), 53–91; [auth.controller.ts](auth.controller.ts#L50), 50. Status adicionais são mantidos, mas 429 usa VALIDATION/mensagem genérica, 503 INTERNAL; filtro não produz Retry-After e login só acrescenta no-store após sucesso. | Lançar simplesmente HttpException não entrega a mensagem/cabeçalhos aprovados. Não é evidência de cache real de credenciais. | Extensão semântica restrita preservando envelope e no-store nos erros de login; #71. |
| RL-A05 — MÉDIA | [migration de convites](../../prisma/migrations/20261009010000_administradores_convites/migration.sql#L24), 24–35 e 81–91; [schema.prisma](../../prisma/schema.prisma#L403), 403–408. Uma PK hash, contador 1–5, uma janela/minuto, booleano e DELETE global por chamada. | Reutilização direta não representa três cotas/janelas/reset e traria limpeza no caminho crítico. Custo sob carga é hipótese a medir, não incidente confirmado. | Estrutura dedicada; reaproveitar padrão de funções/grants e testes, sem alterar outros módulos; #71. Otimização independente do legado somente por issue própria. |
| RL-A06 — MÉDIA | [deploy README](../../../deploy/production/README.md#L3), 3 e 21, pacote candidato e Nginx como pré-requisito; [compose.yaml](../../../deploy/production/compose.yaml#L57), 57–58 e 94–96; [bootstrap.ts](../bootstrap.ts#L72), 72. Nenhuma configuração Nginx versionada encontrada. | Não se pode atestar cadeia de proxies, sanitização, firewall, TLS ou logs reais. Nome de rede `internal` não é prova de isolamento externo. | Obter evidências sanitizadas do §C antes da identificação/homologação; #71 e responsáveis de infraestrutura. Não alterar Nginx nesta tarefa. |
| RL-A07 — BAIXA | [auth.service.ts](auth.service.ts#L42), 42–57; [senha.ts](../identidades/domain/senha.ts#L31), 31–51; [SQL de login](../../prisma/migrations/20260927020000_harden_login_credential_revision/migration.sql#L36), 36–61. Mesmo scrypt fictício para ausente; senha correta de conta inelegível ainda abre transação adicional; hash malformado retorna antes do scrypt. | Corpo/status neutros observados no código; tempo constante não demonstrado. Diferenças temporais/contenda são risco residual a investigar, não enumeração explorável confirmada. | Medição controlada de RNF-015/CA19 na #71; eventual correção além do limitador exige issue específica. Não mudar scrypt unilateralmente. |
| RL-A08 — INFORMATIVA | [conta.service.ts](../minha-conta/conta.service.ts#L58), 58–61, admite IP e conta em chamadas separadas; [SMTP SQL](../../prisma/migrations/20261028010000_teste_smtp/migration.sql#L20), 20–38, lock global/janelas móveis sobre eventos. | Padrões de outros módulos têm semânticas distintas e não demonstram atomicidade conjunta/reset seletivo do login. | Não forçar motor genérico; usar capacidade própria do auth; #71. Alterações de semântica de Minha Conta/SMTP são issues independentes. |
| RL-A09 — INFORMATIVA | [migration de sessões](../../prisma/migrations/20260927010000_create_opaque_sessions/migration.sql#L10), 10–28; [SQL corretivo](../../prisma/migrations/20260927020000_harden_login_credential_revision/migration.sql#L42), 42–60 e 72–89. Sessão única, revisão e expiração são garantias existentes. | Reset do rate limit não pode desfazer controles ou revogar sessões por bloqueio temporário. Nenhuma regressão de runtime foi testada aqui. | Preservar fronteiras existentes e provar regressão CA22/23; #71. |
| RL-A10 — INFORMATIVA | [application-exception.filter.ts](../common/errors/application-exception.filter.ts#L68), 68–91; [processar-recuperacoes.service.ts](../recuperacao-senha/processar-recuperacoes.service.ts#L25), 25–49. Há logs de erro interno e ciclos periódicos, sem telemetria/expurgo dedicado de login. | Observabilidade e limpeza aprovadas ainda precisam ser entregues; logs externos não verificados podem ter políticas diferentes. | Implementar métricas/expurgo restritos na #71, revisar logs controlados; evidência de provedor na homologação. |

### C. Topologia e confiança de IP

```text
Navegador → Next.js BFF (Vercel prevista) → HTTPS/Nginx previsto → Fastify → PostgreSQL
Cliente direto ──────────────────────────→ HTTPS/Nginx previsto → mesmo backend/banco
```

O código comprova o relay, não a hospedagem Vercel ou o Nginx instalado. `deploy/production/compose.yaml` prevê PostgreSQL sem porta publicada e API em loopback do host; `bootstrap.ts` escuta todas as interfaces do contêiner em produção. Docker bridge pode alterar o peer visto no Fastify; não foi inspecionada rede em execução. HTTPS é pré-requisito no README candidato, sem certificado/configuração examinados. Não há evidência local de CDN/LB adicional, nem prova de sua ausência. Configuração privada Vercel, variáveis reais e configurações da EC2 não foram acessadas. `.vercelignore` não rastreado é trabalho preexistente, sem valor probatório de implantação.

Conforme a [documentação Vercel](https://vercel.com/docs/headers/request-headers#x-forwarded-for), a plataforma sobrescreve XFF por padrão; há exceção Trusted Proxy Enterprise e ressalvas a proxies adicionais. Usá-lo como fonte no BFF exige validar a cadeia do projeto. [Fastify trustProxy](https://fastify.dev/docs/latest/Reference/Server/#trustproxy) fica desativado por padrão e admite confiança restrita. [Nginx realip](https://nginx.org/en/docs/http/ngx_http_realip_module.html) exige origens explicitamente confiáveis; [proxy_set_header](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header) permite sobrescrita. Prefixos de cabeçalho não autenticam a requisição. Consultas oficiais em 05/12/2026; nenhuma garantia de provedor foi validada neste deployment.

Evidências exigidas: configuração efetiva Nginx com includes e versão/módulos, realip/headers/TLS/logging; portas/firewall/security groups e rede interna; projeto/runtime/rotas Vercel, proxies anteriores e fonte efetiva do IP; peer observado no Fastify, proxies permitidos e teste controlado de cabeçalhos forjados; paridade direta/BFF em IPv4/IPv6; HTTPS e segregação de segredos sem revelar valores. Para hoje, somente o peer do transporte observado é fonte direta, sem garantir que represente o cliente final. Nenhum IP de usuário recebido em cabeçalho pelo backend já é autenticado pelo código atual.

### D. Compatibilidade e reutilização

| Mecanismo observado | Garantias/padrões aproveitáveis | O que não reutilizar como política de login |
|---|---|---|
| ConviteLimite/ativação e validação de convite | PK hash, CHECK, UPSERT condicional, relógio SQL, RLS ENABLE/FORCE, sem DML runtime, função fixa com search_path/grants restritos. | Cinco/minuto por chave e retorno booleano, SHA-256 sem segredo, ausência de expiração indexada/recibo/reset; DELETE global a cada chamada. |
| Recuperação | `PrismaRecuperacaoRepository.limitar` usa a função de convites; namespaces de operação, limite antes de lookup, recibo neutro, reserva/lease e SMTP fora da transação. | Prazos e transições próprios, chave SHA-256 e limite por conta de envio não são as dimensões/login. Não reabrir regras aprovadas de recuperação. |
| Minha Conta | `ContaRepository.limitar` usa a função de convites; reautenticação limita antes de scrypt, valida sessão/revisão e escreve sob lock. | Conta é usuário autenticado, limites são sequenciais por IP/ID; não há admissão conjunta nem reset seletivo de login. IP de relay pode ser compartilhado, conforme contrato existente. |
| Configuração/teste SMTP | RLS/funções restritas; reserva auditada antes do custo externo, índice parcial e lock transacional, eventos de resultado. | Janela móvel sobre auditoria imutável, ator autenticado e serialização global; login exige contador descartável, janela fixa e alta concorrência por chaves. |
| Anexos de OS | Reconciliador periódico, prevenção de sobreposição local e SQL com lotes/SKIP LOCKED/lease para coordenação entre instâncias. | Semáforos de memória/CPU/rede são específicos e alguns por instância; não atendem persistência de login. Limpeza de objetos não é expurgo de contadores. |
| Database/Auth | `GlobalTransactionExecutor` para chamada fixa parametrizada de função pré-tenant, Prisma privado, runtime NOBYPASSRLS, policies explícitas do owner. | Executor não concede bypass nem consulta genérica. Não criar tenant fictício, exportar Prisma ou modificar `AuthorizedTenantTransactionExecutor`. |

Não foi identificado scheduler durável genérico ou processo horário de limpeza de login. Os ciclos Nest existentes podem orientar uma implementação própria. A semântica de expiração deve ser independente do job. A viabilidade do reset exige recibo/geração e posição de admissão descritos no Documento 03 §7.1; nenhum teste atual prova essa invariante nova.

### E. Consolidação documental

| Arquivo | Revisão | Alterações desta MVP-03A |
|---|---|---|
| [Documento 01](../../../docs/requisitos/01-visao-e-escopo.md) | 1.0 preservada | Apenas referência arquitetural do §17.4 para v1.9; escopo/estado histórico preservados. |
| [Documento 02](../../../docs/requisitos/02-catalogo-de-requisitos.md) | 1.5 → 1.6 | Cabeçalho/status, adendo do Domínio 02, R01–R10, CA01–CA27, rastreabilidade, P-06 parcial e registro de revisão. |
| [Documento 03](../../../docs/arquitetura/03-arquitetura-tecnica-v1.4.md) | 1.8 → 1.9 | Cabeçalho/data/status, referência vigente do Documento 02, §§6.1/7.1/10.1/11.1/12.1/13/14 e registro de revisão no §16. Nome histórico mantido. |
| Este contrato | Adendo datado | Corrige descrição do erro público e situa inspeção antiga do frontend; registra auditoria, evidências, riscos e plano, com links à fonte normativa. |

Preservados os IDs, aprovações e adendos anteriores, especialmente vendas/caixa MVP-02, OS/S04-01 e anexos/DC-11. Não se atribui revisão cruzada da MVP-03A a Pedro por existir revisão anterior da MVP-02. P-01/DC-08 e demais políticas de segurança continuam nos respectivos marcos.

### F. Ordem técnica preliminar da MVP-03B (#71)

1. Deliberar contrato de falha de IP/BFF e obter evidências da cadeia de ingresso; formalizar nomes de cabeçalhos/segredos privados e códigos HTTP públicos conforme convenções. Revisar topologia de desenvolvimento/teste sem simular confiança Vercel em produção. Não criar branch de implementação nesta atividade.
2. Projetar estrutura própria, funções restritas, grants/policies e migration incremental. Provar admissão conjunta e ausência de consumo parcial, relógio depois de espera, ordem determinística de locks, expiração e recibo/geração de reset. Revisar fronteira de conclusão de sessão/reset sem locks durante scrypt.
3. Integrar capacidade ao repositório/módulo de Auth por DI e serviço de aplicação antes de busca de credenciais; preservar revisão de senha, sessão única, inatividade, Origin/CSRF e RLS operacional. Falha de persistência/commit fecha autenticação. Validar erros antes de afirmar compatibilidade executável.
4. Adaptar serializador/filtro existente com tratamento restrito, preservando envelope e respostas não cacheáveis; relay e route handler autenticam o serviço/encaminham origem; serviço cliente/formulário preservam 429/503/Retry-After e feedback local sem toast/retry automático.
5. Entregar expurgo e telemetria técnica próprios com retenção aprovada e privilégios mínimos. Medir crescimento, locks, conexões e scrypt sem introduzir teto global não aprovado. Revisar logs do Korus e provedores separadamente.
6. Executar LOGIN-RL-01-CA01–CA27: PostgreSQL real descartável/runtime restrito, HTTP Fastify e BFF, concorrência controlada, reinício/múltiplas instâncias, spoofing e paridade, reset fora de ordem, falha de commit, expurgo e regressão de sessões/RLS. Usar scripts existentes de testes/lint/typecheck/build na implementação. Homologar infraestrutura somente com autorização/evidências próprias; nunca atacar produção.

### G. Decisões, riscos e bloqueios

- **Aprovado:** política funcional/técnica expressa em LOGIN-RL-01, inclusive limites, persistência PostgreSQL, fail-closed, requisitos de confiança BFF/API e retenção técnica. Nenhuma nova aprovação coletiva presumida.
- **Detalhamento compatível a revisar na #71:** função SQL restrita, admissão transacional conjunta, relógio SQL, ordem de locks, recibo de admissão/geração e marcador de reset. É desenho viável por análise, sem schema/estratégia executável aprovada ou teste de implementação nesta etapa.
- **Deliberação necessária:** resposta exata diante de IP ausente/inválido/topologia não verificável. Recomendação explícita no Documento 03 §6.1: rejeição neutra 403 para BFF não autenticado e 503 para falha de identificação, `no-store`, sem fallback/lookup/scrypt; códigos/mensagens e eventual Retry-After desses casos ainda não aprovados. Isso bloqueia a implementação da parte afetada, não a formalização dos parâmetros já aprovados.
- **Riscos residuais identificados:** indisponibilidade temporária de conta conhecida provocada por terceiros, compartilhamento NAT, rotação IPv6 e ataques distribuídos. A política não basta para garantir capacidade global ou volume máximo de registros; prefixo IPv6 e proteção global devem ser avaliados em issue independente, sem valores novos nesta revisão.
- **Rotação:** HMAC novo muda chaves e pode zerar cotas/fragmentar instâncias; estratégia de transição preservando restrições requer plano e deliberação, sem reset silencioso. Segredo BFF separado, privado, com rotação própria; não resolve comprometimento integral do processo/runtime.
- **Evidências indisponíveis/bloqueios de homologação:** itens do §C, performance real e logs/retenção dos provedores. Sem esses elementos não se atesta produção; configurações candidatas não provam implantação. Retenção técnica não encerra análise jurídica P-01/DC-08. Divergências históricas não relacionadas no Documento 01 permanecem como registro datado e não substituem as decisões posteriores.

### H. Git e validação desta atividade

Antes das alterações: branch e origin corretos, HEAD `789f5ad`, nenhum diff tracked staged/unstaged; três arquivos não rastreados preexistentes: `frontend/.21st/DESIGN.md`, `frontend/.vercelignore` e `frontend/src/features/session/AUTH-LOGIN-STATUS.md`. Preservá-los integralmente. Alterações desta tarefa limitadas aos quatro Markdown da seção E; nenhum código, configuração executável, schema, SQL/migration ou `.github/` alterado. Sem commit, push, merge, PR ou deploy.

Verificações documentais executadas: `git diff --check`, revisão de `git diff`/`--stat`, escopo de quatro Markdown e staged vazio: **aprovadas**. Conferência por script de leitura: **aprovada** para 36 links locais novos (arquivos, âncoras e linhas citadas), 10 regras/27 critérios, parâmetros aprovados, preservação textual das 580 definições RF/RN/RNF anteriores, comparação integral dos adendos de vendas/OS/DC-11 e hashes idênticos dos três arquivos não rastreados preexistentes. As demais definições anteriores permanecem sem alteração no diff. Testes de implementação, lint/build, banco e homologação: **não executados**, pois não há implementação autorizada. Produção: **inconclusiva por limitação do ambiente**, sem acesso à configuração efetiva. Não usar resultados históricos deste contrato como prova da MVP-03B.

**Classificação da atividade: APROVÁVEL COM RESSALVAS.** Política formalizada e compatível por inspeção; resolver o contrato de falha de IP antes da parte afetada e comprovar infraestrutura/concorrência antes da homologação. Próximas ações do desenvolvedor: revisar o diff documental, obter revisão cruzada prevista e deliberar a lacuna; registrar a decisão na issue e conduzir a #71 em branch própria apenas na etapa de implementação autorizada.

## Implementação MVP-03B — Issue #71 (11/12/2026)

Autorização funcional/técnica de Matheus na solicitação de implementação da
[#71](https://github.com/korus-erp/korus-erp/issues/71), sobre LOGIN-RL-01 e o commit
documental `44083f2b105db0e90ced077129fcc028d0ed72d7`. O complemento desta solicitação
aprova 403 para BFF não autenticado e 503/`Retry-After: 30` para origem confiável
indisponível. Não se presume revisão cruzada de Pedro, homologação, resolução
integral de P-06/DC-07 ou validação jurídica de P-01/DC-08.

### Fluxo e componentes

1. Hook HTTP preserva Origin/CSRF, CORS e `no-store`; controller valida o contrato
   existente de corpo. `LoginOrigin` estabelece a origem de transporte confiável.
2. `AuthService.login` aplica `trim()` ao e-mail, preservando caixa e identidade
   exata, e exige `LoginRateLimitService.admit` antes de consultar credenciais.
3. HMAC-SHA256 deriva três chaves de arrays JSON UTF-8, com namespace
   `korus.login.v1` e dimensões `ip`, `account` e `pair`. Arrays delimitam
   inequivocamente componentes. IP é canonicalizado antes da derivação.
4. `PrismaLoginRateLimitRepository` executa somente a função SQL fixa de admissão
   pelo `GlobalTransactionExecutor`. Nenhum contexto fictício de tenant/sessão é
   criado. A admissão só é entregue ao serviço após o commit.
5. Se admitido, lookup e scrypt vigentes executam fora da transação do limitador.
   Conta ausente utiliza o mesmo hash fictício anterior. Falha de senha/estado
   mantém o mesmo 401 público e conserva a admissão.
6. Senha válida chama `korus_auth_login_limitado` por `PrismaAuthRepository`.
   Revisão de credencial, elegibilidade, sessão única, evento LOGIN e reset
   seletivo são confirmados juntos. Só após o commit se retorna identidade e
   cookie. Falha dessa transação reverte sessão, revogação e reset; a admissão
   anterior continua contabilizada. Não há transação aberta durante scrypt.
7. Relay constrói os cabeçalhos privados, faz uma única chamada e projeta erros
   seguros. Formulário informa 429/tempo restante, impede envio durante o prazo
   e preserva valores; não há toast, retry automático ou persistência de senha.

Classes e contratos ficam em `backend/src/auth/login-*`, no adaptador
`prisma-login-rate-limit.repository.ts`, nos serviços/controller/módulo Auth e no
serializador/filtro HTTP existentes. No frontend, a integração está em
`services/login-proxy.ts`, `login-relay.ts`, `login-service.ts` e `login-form.tsx`.
O route handler existente continua delegando ao relay; não recebe configuração
de segurança do navegador. `next.config.ts` apenas carrega variáveis privadas
autorizadas do `.env` central, sem usar `env` público do Next.

### Política e configuração

| Dimensão | Padrão de admissões | Janela fixa | Variáveis privadas de override |
|---|---:|---:|---|
| IP | 60 | 300 s | `LOGIN_RATE_LIMIT_IP_ATTEMPTS`, `LOGIN_RATE_LIMIT_IP_WINDOW_SECONDS` |
| Conta | 10 | 900 s | `LOGIN_RATE_LIMIT_ACCOUNT_ATTEMPTS`, `LOGIN_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS` |
| Par | 5 | 300 s | `LOGIN_RATE_LIMIT_PAIR_ATTEMPTS`, `LOGIN_RATE_LIMIT_PAIR_WINDOW_SECONDS` |

Janelas iniciam na primeira admissão. Todas as dimensões precisam permitir a
tentativa. Rejeições não incrementam nem prolongam janelas e não criam recibos.
Quando a janela expira (`agora >= expira_em`), a próxima admissão abre geração
nova sem depender do expurgo. Sucesso sem saldo posterior deixa o contador zero;
a próxima admissão dessa dimensão inicia nova janela.

`LoginRateLimitConfig` valida na inicialização limites inteiros de 1 a 100.000 e
janelas inteiras de 1 a 86.400 segundos. São faixas técnicas de validação, não
novos limites adicionais de tráfego. A proteção fica habilitada por padrão
(`LOGIN_RATE_LIMIT_ENABLED=true` ou omitida) e é obrigatoriamente ativa em
testes da política de segurança, ambientes compartilhados, homologação e
produção; conforme revisão autorizada em 12/12/2026, `LOGIN_RATE_LIMIT_ENABLED=false`
é aceito exclusivamente em desenvolvimento local isolado validado pelo servidor
(ver [revisão de 12/12/2026](#revisão-de-desenvolvimento-local-isolado--issue-71-12122026)).
Aplicar mudanças de política de forma coordenada entre instâncias. A expiração persistida
da janela vigente não é reescrita por uma mudança de duração; novos limites de
admissão passam a ser usados pelo servidor reiniciado.

| Variável | Escopo e contrato |
|---|---|
| `LOGIN_RATE_LIMIT_ENABLED` | Servidor backend e frontend (nunca `NEXT_PUBLIC_`): `true` (padrão quando omitida) ou `false` exclusivamente em desenvolvimento local isolado validado por múltiplos sinais de ambiente, serviços HTTP locais e banco `korus_dev` local. Rejeitada fora desse escopo. |
| `LOGIN_RATE_LIMIT_HMAC_SECRET` | Exclusiva do backend; 32 bytes aleatórios codificados em 64 hexadecimais. Obrigatória sempre que `LOGIN_RATE_LIMIT_ENABLED` estiver ativa (`true` ou omitida). |
| `BFF_PROXY_SECRET` | 32 bytes aleatórios em hexadecimal, distintos do HMAC; mesmo valor no servidor frontend e backend. Nunca `NEXT_PUBLIC_`. Obrigatória sempre que `LOGIN_RATE_LIMIT_ENABLED` estiver ativa. |
| `AUTH_TRUSTED_PROXIES` | Backend: lista separada por vírgula dos IPs **exatos dos peers observados**, não redes, curingas ou nomes. Obrigatória em produção; deve permanecer vazia no modo local simplificado (`LOGIN_RATE_LIMIT_ENABLED=false`). |
| `BFF_IP_SOURCE` | Frontend servidor quando `LOGIN_RATE_LIMIT_ENABLED` está ativa: `vercel` (homologação/produção Vercel) ou `local-proxy` (ensaio local do limitador com proxy reverso); ausente/desconhecida fecha o login com 503. Deve permanecer vazia quando `LOGIN_RATE_LIMIT_ENABLED=false`. |
| `BFF_IP_TOPOLOGY_VERIFIED` | `true` somente após conferir o projeto/ingresso Vercel; exigida no modo `vercel`, junto de `VERCEL=1` fornecido pela plataforma. Deve ser `false`/vazia no modo local simplificado. |

Segredos não têm defaults e não são gerados pelo runtime. Gerar cada segredo de
forma independente e portável (Windows, Linux e macOS) com:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
# ou, onde OpenSSL estiver instalado:
openssl rand -hex 32
```

Não usar senhas humanas ou exemplos de teste. Quando o limitador está ativo
(padrão), ausência, formato inválido ou igualdade entre segredos impede a
inicialização do backend com mensagem objetiva indicando a variável ausente ou
inválida (`StartupConfigurationError`, sem expor valores, URLs, credenciais ou
stack traces), e o BFF falha fechado por requisição (`503` + `Retry-After: 30`)
com diagnóstico server-side sem segredos. Não copiar URLs de banco nem valores
reais aos exemplos ou ao histórico do shell.

### Modelo, transações, locks e privilégios

Migration incremental:
`backend/prisma/migrations/20261211010000_login_rate_limit/migration.sql`.
Nenhuma migration anterior foi modificada. Modelos correspondentes e cliente
Prisma foram gerados pelo script existente.

| Tabela | Conteúdo mínimo |
|---|---|
| `login_limites` | PK `(dimensao, chave HMAC)`, geração UUID, início, expiração, sequência, marcador `reset_ate`, saldo `admissoes`; CHECKs de integridade e índice de expiração. |
| `login_admissoes` | UUID imprevisível de recibo interno, chaves/gerações/posições de conta e par e expiração; índice de expiração. Sem FK que confunda gerações recriadas. |
| `login_telemetria` | PK hora/evento, quantidades, soma/máximo de latência e amostra agregada de bytes/estimativa de linhas. Sem identificadores pessoais ou HMACs. |

As três tabelas têm ENABLE/FORCE RLS, policy explícita para `korus_migrator` e
nenhum SELECT/DML para PUBLIC/runtime. Funções SECURITY DEFINER pertencem ao
migrador restrito, fixam `search_path=pg_catalog, pg_temp`, qualificam objetos
e não usam SQL dinâmico. EXECUTE de PUBLIC é revogado na própria migration.
Runtime recebe somente as quatro capacidades novas: `korus_login_admitir`,
`korus_auth_login_limitado`, `korus_login_telemetria` e `korus_login_expurgar`.
`korus_login_lock_id` é auxiliar privado sem EXECUTE runtime.

Admissão adquire os três advisory locks transacionais em ordem crescente do
**ID bigint efetivo**, incluindo colisões do hash. Isso protege chaves ainda
ausentes e impede inversão por ordenação textual diferente. Colisões apenas
serializam chaves adicionais. Depois de todos os locks, amostra
`clock_timestamp()` do PostgreSQL; verifica todas as restrições antes de qualquer
DML e, somente se permitidas, atualiza as três dimensões e emite o recibo na
mesma transação. Não há lock global ou sequência SELECT/UPDATE desprotegida.

Na conclusão, bloqueia o recibo, adquire os locks da conta/par na mesma ordem e
executa a função de sessão existente. Para cada geração correspondente, avança
`reset_ate = greatest(reset_ate, posição_do_recibo)` e mantém
`admissoes = sequencia - reset_ate`. Geração UUID impede ABA após expurgo ou
recriação. IP não é tocado; outros pares também não. Sucessos atrasados não
retrocedem o marcador, nem retiram admissões posteriores. Recibo é removido
somente no sucesso confirmado. Replay do recibo não cria outra sessão e não
altera novamente os contadores; retorna indisponibilidade segura. Não há endpoint
de reset ou grant de reset arbitrário. A função antiga de sessão permanece como
capacidade de confiança já existente do runtime, sem endpoint SQL; comprometer
integralmente o runtime continua fora das garantias desse controle.

Os testes usam autenticação real com `korus_runtime` NOBYPASSRLS, não migrador
no caminho HTTP. `AuthorizedTenantTransactionExecutor`, RLS operacional,
algoritmo scrypt, expiração de 15 minutos, sessão única e revogações anteriores
permanecem. Os fixtures antigos apenas isolam as novas tabelas entre testes,
passam o IP de teste e compõem as novas dependências; não desativam o limitador.

### Contrato HTTP efetivo

Todas as respostas de login são `Cache-Control: no-store`. Não se adiciona cookie
em rejeição. O filtro global único preserva `{ statusCode, code, message, requestId }`.

| Situação | HTTP / cabeçalhos / mensagem |
|---|---|
| Limite | 429, `VALIDATION`, `Retry-After` inteiro pelo ceil do maior prazo entre as dimensões esgotadas. “Muitas tentativas de acesso. Tente novamente mais tarde.” |
| Origem/persistência indisponível | 503, `INTERNAL`, `Retry-After: 30`. “Autenticação temporariamente indisponível. Tente novamente mais tarde.” |
| Comunicação que reivindica BFF inválida | 403 neutro, `AUTHORIZATION`, sem identificar segredo ou motivo interno. |
| Credencial/estado recusado | 401 público anterior; relay mantém `INVALID_CREDENTIALS`; formulário mostra “E-mail ou senha inválidos.” |

O relay preserva 429/503 e o `requestId` válido, mas reconstrói mensagem/code
permitidos e descarta corpos arbitrários, cookies e headers secretos de erro.
Também preserva 403 do backend de forma neutra. Retry-After válido é inteiro
positivo até 86.400 no 429 e no 503; prazo inválido é descartado. O backend
classifica indisponibilidade do limitador/origem com 503/30; um prazo válido do
ingresso é preservado sem substituição. Origem confiável indisponível no BFF
recebe 503/30. Transporte/timeout, configuração genérica ou resposta upstream
inválida recebem 503 sem prazo inventado, conforme o esclarecimento aprovado
na rodada de correções. O formulário só bloqueia por 429 com prazo válido. O prazo é uma
fotografia, não reserva de nova admissão, e recarregar não reinicia as cotas do banco.

### Desenvolvimento e testes

A API local sem proxy usa o peer real do socket, ignorando XFF/X-Real-IP e
cabeçalhos de origem não autenticados. IPv4 mapeado em IPv6 converge ao IPv4;
IPv6 equivalente converge à forma comprimida. Listas, portas, zone IDs e IP
inválido são recusados no contrato autenticado. E-mail continua sensível a caixa.

`Request` do Next não fornece um peer de socket confiável. Por autorização de
12/12/2026, o procedimento cotidiano de desenvolvimento local **não exige proxy
externo** (`local-login-proxy.mjs` removido do fluxo da equipe):

1. **Desenvolvimento local cotidiano (`http://localhost:3000/login` sem proxy):**
   definir no `.env` único da raiz `DATABASE_URL` com `korus_runtime` apontando
   para `korus_dev` local (`localhost`, `127.0.0.1` ou `[::1]`), `PORT=3333`,
   `KORUS_BACKEND_URL=http://127.0.0.1:3333`,
   `KORUS_PUBLIC_BACKEND_URL=http://127.0.0.1:3333`,
   `AUTH_TRUSTED_ORIGINS=http://localhost:3000`, `AUTH_COOKIE_SECURE=false` e
   `LOGIN_RATE_LIMIT_ENABLED=false` (mantendo `AUTH_TRUSTED_PROXIES=`,
   `BFF_IP_SOURCE=` e `BFF_IP_TOPOLOGY_VERIFIED=false`). O Next.js encaminha
   `POST /auth/login` apenas com `Content-Type` e `Origin`, sem inventar IP; o
   backend valida peer loopback, rejeita cabeçalhos `X-Korus-Bff*` não
   autenticados com 403 e cria a sessão real via `public.korus_auth_login`.
2. **Testes locais específicos do rate limit:** manter ou definir
   `LOGIN_RATE_LIMIT_ENABLED=true` (ou omitir a variável), gerar
   `LOGIN_RATE_LIMIT_HMAC_SECRET` e `BFF_PROXY_SECRET` independentes (64 hex
   cada) e testar (a) diretamente a API com `Origin` autorizado usando o peer
   real do socket, ou (b) pelo BFF com `BFF_IP_SOURCE=local-proxy` atrás de um
   ingresso HTTP local de teste que sobrescreva `X-Korus-Local-Ip` e
   `X-Korus-Local-Secret` validado por `timingSafeEqual`.
3. **Homologação (Vercel Preview/Staging + API HTTPS atrás de Nginx):**
   `LOGIN_RATE_LIMIT_ENABLED=true` obrigatório (`false` é rejeitado pelo servidor
   diante de `VERCEL`/`VERCEL_ENV`, `NODE_ENV`, `AUTH_COOKIE_SECURE=true`,
   `AUTH_TRUSTED_PROXIES`, URLs HTTPS ou banco não local). Exige segredos HMAC e
   BFF independentes, `AUTH_TRUSTED_ORIGINS` com a origem HTTPS exata do ambiente,
   `AUTH_TRUSTED_PROXIES` com os peers exatos do Nginx, `BFF_IP_SOURCE=vercel` e
   `BFF_IP_TOPOLOGY_VERIFIED=true` após conferência do ingresso.
4. **Produção (Vercel Production + EC2/Docker/Nginx):** mesmas exigências
   obrigatórias de homologação, com `NODE_ENV=production`, `DATABASE_URL` com
   `korus_runtime` no banco produtivo (`korus_prod`), `AUTH_COOKIE_SECURE=true`,
   origens e `KORUS_BACKEND_URL` exclusivamente HTTPS e segredos exclusivos de
   produção fora do repositório.

| Ambiente | `LOGIN_RATE_LIMIT_ENABLED` | Variáveis obrigatórias de autenticação/BFF | Comportamento em ausência/invalidez |
|---|---|---|---|
| Desenvolvimento local isolado | `false` | `DATABASE_URL` (`korus_runtime` em loopback/`korus_dev`), `AUTH_TRUSTED_ORIGINS` (`http://localhost:3000`), `KORUS_BACKEND_URL` (`http://127.0.0.1:3333`), `AUTH_COOKIE_SECURE=false`; `AUTH_TRUSTED_PROXIES` e `BFF_IP_SOURCE` vazios | Qualquer sinal de ambiente compartilhado/remoto/HTTPS/proxy impede subida do backend e fecha o BFF com 503/30 |
| Testes do rate limit | `true` (ou omitida) | `LOGIN_RATE_LIMIT_HMAC_SECRET` (64 hex), `BFF_PROXY_SECRET` (64 hex distinto), `AUTH_TRUSTED_ORIGINS`; no BFF, `BFF_IP_SOURCE=local-proxy` com ingresso local autenticado | Segredo ausente/inválido/igual impede subida do backend; BFF sem origem autenticada retorna 503/30 |
| Homologação | `true` (obrigatório) | Segredos HMAC e BFF independentes (64 hex), `AUTH_TRUSTED_ORIGINS` (HTTPS), `AUTH_COOKIE_SECURE=true`, `AUTH_TRUSTED_PROXIES` (IPs exatos), `KORUS_BACKEND_URL` (HTTPS), `BFF_IP_SOURCE=vercel`, `BFF_IP_TOPOLOGY_VERIFIED=true` | Backend recusa iniciar; BFF retorna 503/30 fail-closed |
| Produção | `true` (obrigatório) | Mesmas de homologação + `NODE_ENV=production` e `KORUS_PUBLIC_BACKEND_URL` (HTTPS) | Backend recusa iniciar; BFF retorna 503 fail-closed |

Testes unitários e de persistência da suíte oficial removem eventual
`LOGIN_RATE_LIMIT_ENABLED` do ambiente do processo em `login-test-environment.ts`
e definem segredos aleatórios exclusivamente no setup do Vitest, garantindo que
toda a suíte de segurança execute com a proteção habilitada por padrão. Testes
de persistência criam PostgreSQL 18 vazio via script isolado e separam roles.
Mocks e spies de teste não representam integração externa ou homologação.

### Produção e homologação obrigatória

A documentação oficial [Vercel Request headers](https://vercel.com/docs/headers/request-headers#x-forwarded-for),
consultada em 11/12/2026, descreve sobrescrita de XFF por padrão e a exceção
Enterprise Trusted Proxy. `x-vercel-forwarded-for` não autentica qualquer cliente
da API. O modo `vercel` lê **somente** XFF da Function após configuração explícita
do operador. Não aceitar listas ou presumir que proxies anteriores preservam o
IP real. `BFF_IP_TOPOLOGY_VERIFIED=true` é uma confirmação operacional exigida pelo
código; seu valor não constitui evidência de homologação neste repositório.

Backend reconhece BFF somente pela combinação construída pelo servidor:
`X-Korus-Bff: 1`, `X-Korus-Bff-Secret` e `X-Korus-Client-Ip` canonicalizado.
Qualquer presença parcial reivindica o contrato BFF e exige autenticação; acesso
direto legítimo sem esses campos não precisa do segredo. Em produção, também
exige peer autorizado e protocolo HTTPS recebido do ingresso autorizado.

`AUTH_TRUSTED_PROXIES` configura `trustProxy` do Fastify somente no primeiro hop
e nos IPs explícitos. Para API direta, o resolvedor usa o socket e
`X-Korus-Ingress-Ip` **somente** quando o socket pertence ao ingresso autorizado;
nunca usa `request.ip` como fonte arbitrária de XFF. O Nginx externo precisa
sobrescrever esses campos, preservando o contrato BFF para autenticação no backend.
Trecho conceitual a adaptar no `location` existente, sem substituir outras rotas:

```nginx
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Korus-Ingress-Ip $remote_addr;
# Não usar $proxy_add_x_forwarded_for. Os três campos X-Korus-Bff/Secret/Client-Ip
# podem atravessar o ingresso; o backend autentica o segredo antes de usá-los.
```

Não há configuração Nginx efetiva versionada, nem acesso ao projeto Vercel ou
firewall real. Não inventar peer Docker/rede. O Compose candidato continua
publicando API só em `127.0.0.1:3333` e PostgreSQL sem porta; foi acrescida apenas
a passagem das configurações obrigatórias. Não houve deploy. Antes de liberar:

1. Conferir `nginx -T` sanitizado, TLS, includes, realip, eventuais CDNs/LBs,
   logging e sobrescrita dos headers; não coletar secrets em evidências.
2. Conferir firewall/security groups, redes Docker, portas e o peer efetivamente
   visto no Fastify. Definir apenas esses peers em `AUTH_TRUSTED_PROXIES`.
3. Conferir projeto/runtime/domínios Vercel, proxies anteriores e eventual Trusted
   Proxy; comprovar que XFF da Function não é controlado pelo navegador. Só então
   habilitar a confirmação de topologia no ambiente privado do frontend.
4. Prover HTTPS BFF→Nginx e segredo BFF em ambos os servidores; HMAC só no backend.
   Bloquear acesso público à porta interna Fastify. Não gravar os segredos em
   access/error logs, body logging, telemetria do provedor ou Next público.
5. Repetir testes controlados de spoofing, duplicatas, IPv4/IPv6, paridade API/BFF,
   429/503, cookies, Origin e recuperação no ambiente de homologação autorizado.
   Não realizar força bruta ou carga em produção.
6. Validar retenção real dos logs de plataforma/Nginx e capacidade/limpeza no
   ambiente, incluindo o backlog do expurgo. Revisar privacidade e revisão humana.

### Expurgo, telemetria e rotação

`LoginTelemetry` usa o ciclo de vida Nest existente: executa limpeza ao iniciar e
a cada hora, impede sobreposição local e limita cada ciclo a 20 transações, de
até 500 candidatos de contadores e até 500 exclusões por tabela. Banco coordena instâncias; contadores usam advisory
try-lock e revalidação de expiração, recibos/telemetria usam SKIP LOCKED. Nunca
espera por locks de contador durante a seleção de expurgo nem remove janelas
ativas. Remove contadores/recibos somente 24 h após expiração e agregados técnicos
com mais de 30 dias. Quedas conservam pendências; reinício/próximo ciclo retoma.
Após a migration incremental `20261211020000_login_purge_continuation`, o SQL
retorna explicitamente `remaining` e `contended`. Exclusão parcial com trabalho
restante continua no mesmo ciclo; ausência de progresso adia a contenção para
o próximo ciclo, sem spin. Conclusão, adiamento e orçamento esgotado possuem
resultados técnicos distintos em log. A condição de parada não usa mais
exclusões inferiores a 500 como prova de fim do backlog. A migration original
não é reescrita; grants, RLS e retenções são preservados.
Orçamento de lote limita trabalho, não garante backlog zero sob cardinalidade
arbitrária; monitorar crescimento. Expiração lógica funciona com job parado.

Eventos agregados: admitted, success, failure, limited, unavailable, origin_failure,
latency, purge_failure. Buffer por instância de oito eventos fixos é enviado ao
PostgreSQL a cada minuto; falha recupera o snapshot em memória e emite aviso
estruturado sem detalhes. Não é contingência do limitador. Queda abrupta pode
perder métricas ainda não enviadas; telemetria não é auditoria contábil. O job
também grava bytes das três estruturas e estimativa `pg_class.reltuples`
(possivelmente zero/desatualizada até ANALYZE), sem varredura no caminho de login.
Logs estruturados registram expurgo/falha de telemetria e BFF 503; não contêm IP,
e-mail, senha, token, segredo ou chave HMAC. Retenção de logs externos exige
configuração do operador; somente a retenção PostgreSQL é implementada aqui.

O filtro preserva apenas metadados permitidos e nunca serializa exceção Prisma,
headers ou payload. Fastify de produção continua sem request logger habilitado;
habilitá-lo exige serializers/redaction que não registrem IP/headers/corpo do
login. HMAC é pseudonimização. Expurgo técnico não elimina auditoria de negócio
nem resolve suas pendências jurídicas.

Rotação HMAC **não** deve ser feita em rolling deploy: muda as três chaves e
fragmenta/perde cotas. Sem armazenar identificadores originais, não há migração
reversível dos HMACs. Procedimento conservador sem perda de restrições: suspender
novas admissões no ingresso, drenar requisições, aguardar a maior janela
configurada desde a última admissão confirmada (padrão 900 s), trocar o segredo
coordenadamente em todas as instâncias e reabrir somente quando nenhuma janela
antiga estiver ativa. Manter os registros antigos até o expurgo normal. Não há
rotação automática; perda emergencial de cotas ou transição sem interrupção
precisa de deliberação própria, conforme Documento 03 §11.1.

Rotação BFF é independente: bloquear/drenar temporariamente login, atualizar
frontend/backend juntos e reabrir após verificar comunicação. Não manter
aceitação indefinida de segredo anterior. Guardar segredos e backups fora do banco.

### Evidências locais e limites das conclusões

Suítes, resultados finais e critérios de aceite são consolidados na entrega da
#71. `login-rate-limit.spec.ts` cobre identidade/configuração/origem/fail-closed;
`login-rate-limit.persistence.e2e-spec.ts` cobre contadores, concorrência, reset,
COMMIT, reinício e privilégios; `login-bff.persistence.e2e-spec.mjs` prova relay
real→HTTP→PostgreSQL; os testes de sessão anteriores preservam os três perfis,
revogações e inatividade. No frontend, relay/service e interação cobrem prazo,
mensagem, ausência de retry/toast e preservação de valores.

Primeira execução completa encontrou um fixture que construía AuthService sem
suas novas dependências e uma expectativa da antiga mensagem genérica 503.
Foram adequados à composição real e ao novo contrato neutro, mantendo verificações
de confidencialidade e acrescentando Retry-After/no-store. Nenhum teste foi
desabilitado e as cotas permanecem ativas em testes.

Medição local descartável (Windows, Node 24.15.0, Docker 28.5.1, PostgreSQL 18,
20 admissões sequenciais e 100 simultâneas, pool de 12 conexões, chamadas SQL
sem scrypt): sequenciais p50 5,08 ms/p95 5,87 ms; simultâneas p50 54,08 ms,
p95 79,34 ms e máximo 82,98 ms, incluindo fila do pool. Estruturas com
300 contadores e 100 recibos: 376.832 bytes. Observadas 22 conexões no banco de
teste e um PID esperando lock controlado. CPU do **processo cliente de teste**:
78 ms usuário/16 ms sistema; não é CPU de servidor de produção. Expurgo removeu
303 contadores sinteticamente vencidos em 11,30 ms, preservando janelas ativas
nos testes específicos. Estes números são uma amostra, não capacidade prometida.

Na mesma execução, cinco erros de conta existente custaram 42,43–44,89 ms;
inexistente 42,55–44,72 ms; conta bloqueada com senha válida 48,63–52,70 ms. A sexta
tentativa limitada custou 3,43–3,94 ms. Há diferenças observáveis, inclusive a
transação adicional de elegibilidade; amostra pequena não prova tempo constante
nem enumeração explorável. Spies sobre funções reais comprovaram cinco lookups/
scrypt para cinco admissões e nenhum adicional após 429 ou falha de admissão.

Riscos residuais: negação temporária de conta conhecida por terceiros e cota
compartilhada de NAT (impacto de disponibilidade); abuso distribuído, rotação
IPv6 e cardinalidade elevada (impacto de capacidade); comprometimento de segredo
BFF/runtime (impacto de confiança); perda de métricas antes do flush e resultado
de sessão incerto se houver perda de comunicação após commit. Não há retry
automático; a atomicidade cobre o estado confirmado no PostgreSQL, não entrega
HTTP exatamente uma vez. Prefixo IPv6, limite global, DDoS, nova plataforma de
observabilidade e medidas adicionais precisam de issues próprias. A topologia
de produção e a revisão cruzada continuam não verificadas nesta entrega.


### Matriz de evidências LOGIN-RL-01

“ATENDIDO” abaixo refere-se ao componente e ao ambiente local descartável.
Não equivale a homologação da infraestrutura real. Critérios externos estão
separados explicitamente.

| Critério | Estado | Evidência |
|---|---|---|
| CA01 — 60 admissões por IP | ATENDIDO | Rajada de 75 operações com contas distintas: exatamente 60 recibos, 15 rejeições; somas iguais nas três dimensões. |
| CA02 — 10 por conta | ATENDIDO | 25 operações, IPs distintos: exatamente 10 recibos; rejeição não cria consumo em IP novo. |
| CA03 — 5 por par | ATENDIDO | 20 operações: exatamente cinco recibos e quinze rejeições. |
| CA04 — ataque distribuído | ATENDIDO | Cota compartilhada da conta entre IPs e instâncias, sem consumo parcial na rejeição. |
| CA05 — NAT | ATENDIDO | Contas/pares independentes no mesmo IP, respeitando a cota comum de IP. |
| CA06 — paridade API/BFF | ATENDIDO | Relay real sobre HTTP local e API direta chegam a cinco admissões no mesmo conjunto de chaves. |
| CA07 — spoofing | ATENDIDO | XFF/real-IP/headers arbitrários ignorados; duplicatas/listas rejeitadas pelos resolvedores. Nginx externo ainda não homologado. |
| CA08 — BFF sem autenticação | ATENDIDO | Presença parcial, segredo ausente/inválido e duplicado não alcançam lookup/scrypt; 403 neutro. |
| CA09 — identidade canônica | ATENDIDO | IPv4/IPv6/mapeado, caixa e trim do e-mail e namespaces HMAC; sem folding novo. |
| CA10 — atomicidade concorrente | ATENDIDO | Rajadas e rollback por falha intermediária/COMMIT, sem atualizações parciais. |
| CA11 — reinício | ATENDIDO | Fecha/recria aplicação e pool; mesma cota PostgreSQL continua bloqueada. |
| CA12 — múltiplas instâncias | ATENDIDO | Duas aplicações/conexões compartilham cota, locks e relógio PostgreSQL. |
| CA13 — reset seletivo | ATENDIDO | Sucessos fora de ordem, repetição, admissão posterior, concorrência, expiração/recriação e geração UUID. |
| CA14 — IP preservado | ATENDIDO | Reset de conta/par não modifica saldo/sequência do IP. |
| CA15 — expiração sem job | ATENDIDO | Expiração lógica, igualdade exata via relógio alterado só no fixture e relógio amostrado após espera em lock real. |
| CA16 — rejeição não prolonga | ATENDIDO | Snapshot de linhas idêntico após rejeições repetidas; maior Retry-After com ceil. |
| CA17 — HTTP/UI | ATENDIDO | Relay/service, HTTP real e Testing Library: 429, prazo, envelope, no-store, contagem, preservação de campos e ausência de retry/toast. |
| CA18 — fail-closed | ATENDIDO | Falha real SQL e trigger de commit impedem credencial/scrypt/sessão; 503/30/no-store, sem erro interno exposto. |
| CA19 — neutralidade/tempos | ATENDIDO | Mesmos erros/cotas para contas existentes, ausentes e bloqueadas; amostras temporais registradas, sem alegar tempo constante. |
| CA20 — confidencialidade/retenção | PARCIALMENTE ATENDIDO | Contadores e agregados sem identificadores crus; expurgo de telemetria PostgreSQL testado. Logs e retenção dos provedores externos não verificados. |
| CA21 — bloqueio antes de scrypt | ATENDIDO | Spies sobre lookup/verificação real: nenhuma chamada adicional após rejeição/falha de admissão. |
| CA22 — preservar sessões/estado | ATENDIDO | 429 mantém sessão anterior válida e não modifica estado cadastral. |
| CA23 — regressão de sessões | ATENDIDO | Sessão única, logout, revogações, credencial revisada, inatividade e três perfis nas suítes existentes. |
| CA24 — expurgo concorrente | ATENDIDO | Lotes limitados, try-lock/SKIP LOCKED, múltiplas chamadas e admissão/reset disputando as mesmas chaves; retenção e preservação de janelas ativas; retomada no ciclo/reinício. |
| CA25 — privilégios/RLS | ATENDIDO | Roles reais restritas, DML/leitura direta negados, helper privado, PUBLIC sem EXECUTE e FORCE/ENABLE das novas tabelas; regressões RLS preservadas. |
| CA26 — desempenho/capacidade | PARCIALMENTE ATENDIDO | Latência, pool, locks, bytes, expurgo e chamadas scrypt medidos localmente; CPU do cliente registrada. CPU/limites e capacidade da topologia de produção não medidos. |
| CA27 — origem indisponível | PARCIALMENTE ATENDIDO | 503 fechado nos resolvedores/BFF; sem fallback e configuração obrigatória. Topologia real Vercel/Nginx/Docker não verificada. |

### Git e integração

Branch `feat/issue-71-login-rate-limit`, criada antes de editar código. Base local
`9780dec564dc9c4ee52f8ee0b1fd4d9b92e7a6ba` (`origin/main` disponível na inspeção),
que contém `44083f2` e possui árvore idêntica à especificação documental. Os três
commits posteriores nessa linha são merges de integração. A branch de anexos
`feat/issue-66-os-attachments` não foi alterada. Não há dependência de integrar
separadamente essa branch: sua árvore já está em main. O diff da #71 é somente
as alterações de trabalho sobre essa base; futura integração deve ser revisada
contra main atualizada, sem cherry-pick/merge/rebase automático nesta entrega.

Arquivos afetados: auth/backend e seus erros/bootstrap, migration/schema/cliente
Prisma, fixtures/configuração de testes, relay/serviço/formulário de sessão e
carregamento de ambiente Next, exemplos de ambiente e Compose candidato, este
contrato e os dois complementos normativos estritamente aprovados. Mudanças em
fixtures de OS/estoque/caixa são somente a limpeza das novas tabelas de login;
nenhum código de negócio desses módulos foi alterado.

Permanecem não rastreados e preservados: `frontend/.21st/DESIGN.md`,
`frontend/.vercelignore`, `frontend/src/features/session/AUTH-LOGIN-STATUS.md` e
`korus-issues.json`. `.github/` e `README.md` sem alterações. Não houve instalação
ou atualização de dependências, migração de banco compartilhado/produção, commit,
push, merge, rebase, reset, stash, PR ou deploy. Alterações desta entrega ficam
não staged para revisão do desenvolvedor.


### Inventário dos arquivos desta entrega

Além dos quatro arquivos preexistentes preservados, o diff contém os caminhos
abaixo. O cliente Prisma é gerado; os demais arquivos são código, testes,
configuração ou documentação diretamente relacionados à #71.

```text
.env.example
backend/prisma/schema.prisma
backend/src/auth/AUTENTICACAO.md
backend/src/auth/auth-http.ts
backend/src/auth/auth.controller.ts
backend/src/auth/auth.module.ts
backend/src/auth/auth.repository.ts
backend/src/auth/auth.service.spec.ts
backend/src/auth/auth.service.ts
backend/src/auth/prisma-auth.repository.ts
backend/src/bootstrap.ts
backend/src/common/errors/application-exception.filter.ts
backend/src/common/errors/http-error-response.ts
backend/src/generated/prisma/browser.ts
backend/src/generated/prisma/client.ts
backend/src/generated/prisma/commonInputTypes.ts
backend/src/generated/prisma/internal/class.ts
backend/src/generated/prisma/internal/prismaNamespace.ts
backend/src/generated/prisma/internal/prismaNamespaceBrowser.ts
backend/src/generated/prisma/models.ts
backend/test/administradores.persistence.e2e-spec.ts
backend/test/audit.persistence.e2e-spec.ts
backend/test/auth.persistence.e2e-spec.ts
backend/test/authorization.persistence.e2e-spec.ts
backend/test/bootstrap-super-admin.persistence.e2e-spec.ts
backend/test/caixa.persistence.e2e-spec.ts
backend/test/catalogo-bff.persistence.e2e-spec.mjs
backend/test/categorias.persistence.e2e-spec.ts
backend/test/dev-seed.persistence.e2e-spec.ts
backend/test/empresa-dashboard.persistence.e2e-spec.ts
backend/test/empresas-administrativas.persistence.e2e-spec.ts
backend/test/empresas.persistence.e2e-spec.ts
backend/test/estoque.persistence.e2e-spec.ts
backend/test/identidades.persistence.e2e-spec.ts
backend/test/operacionais.persistence.e2e-spec.ts
backend/test/ordens-servico.persistence.e2e-spec.ts
backend/test/produtos.persistence.e2e-spec.ts
backend/test/rls.persistence.e2e-spec.ts
backend/test/super-admin-dashboard.persistence.e2e-spec.ts
backend/test/tenant-transactions.persistence.e2e-spec.ts
backend/test/unidades-fisicas.persistence.e2e-spec.ts
backend/vitest.config.e2e.ts
backend/vitest.config.persistence.ts
backend/vitest.config.ts
deploy/production/.env.example
deploy/production/compose.yaml
docs/arquitetura/03-arquitetura-tecnica-v1.4.md
docs/requisitos/02-catalogo-de-requisitos.md
frontend/next.config.ts
frontend/src/features/session/components/login-form.tsx
frontend/src/features/session/services/login-relay.test.mts
frontend/src/features/session/services/login-relay.ts
frontend/src/features/session/services/login-service.test.mts
frontend/src/features/session/services/login-service.ts
backend/prisma/migrations/20261211010000_login_rate_limit/migration.sql
backend/src/auth/login-ip.ts
backend/src/auth/login-origin.ts
backend/src/auth/login-rate-limit.config.ts
backend/src/auth/login-rate-limit.repository.ts
backend/src/auth/login-rate-limit.service.ts
backend/src/auth/login-rate-limit.spec.ts
backend/src/auth/login-telemetry.ts
backend/src/auth/prisma-login-rate-limit.repository.ts
backend/src/common/errors/login-error.ts
backend/src/generated/prisma/models/LoginAdmissao.ts
backend/src/generated/prisma/models/LoginLimite.ts
backend/src/generated/prisma/models/LoginTelemetria.ts
backend/test/login-bff.persistence.e2e-spec.mjs
backend/test/login-rate-limit.persistence.e2e-spec.ts
backend/test/login-test-environment.ts
frontend/src/features/session/components/login-rate-limit.interaction.test.tsx
frontend/src/features/session/services/login-proxy.ts
```


### Resultado das verificações da implementação inicial — 11/12/2026

| Comando / escopo | Aprovados | Reprovados | Não executados | Resultado e observação |
|---|---:|---:|---:|---|
| Backend `npm test` | 534 | 0 | 1 | **aprovada**; teste opcional R2 preexistente sem credencial de serviço externo. |
| Backend `npm run test:e2e` | 32 | 0 | 0 | **aprovada**; HTTP/SMTP local. Primeira execução no sandbox teve EACCES; execução autorizada com sockets locais passou. |
| Backend `npm run test:persistence:isolated` | 515 | 0 | 1 | **aprovada**; 23 arquivos, 61 migrations reais e roles separadas, 215,08 s. Smoke opcional de navegador preexistente não habilitado. |
| Frontend `npm test` | 550 | 0 | 0 | **aprovada**; 191 testes Node e 359 de interação. |
| Frontend relay/service de login (`node --test --test-isolation=none ...login-relay.test.mts ...login-service.test.mts`) | 13 | 0 | 0 | **aprovada**, inclusive confirmação após as últimas mudanças do relay. Subconjunto da suíte frontend. |
| Frontend `npm run test:interaction -- src/features/session/components` | 24 | 0 | 0 | **aprovada**; inclui três casos novos do formulário limitado. Subconjunto da suíte frontend. |
| Backend e frontend `npm run lint` | — | — | — | **aprovada** em ambos. |
| Backend e frontend `npm run typecheck` | — | — | — | **aprovada** em ambos. |
| Backend e frontend `npm run build` | — | — | — | **aprovada** em ambos; Prisma gerado pelo prebuild existente. |
| Backend `npm run prisma:validate` | — | — | — | **aprovada**. Validação SQL das migrations também aprovada no banco vazio. |
| `git diff --check` e `git diff --no-index --check -- NUL <arquivo novo>` | — | — | — | **aprovada**; sem erros também nos 18 arquivos novos. |
| Homologação Vercel/Nginx/firewall, logs externos e capacidade de produção | — | — | — | **inconclusiva por limitação do ambiente**; configurações reais não acessadas, sem deploy. |
| QA visual/tecnologia assistiva em navegador real | — | — | — | **não executada**; os testes DOM não substituem essa avaliação. |

A suíte completa teve execuções intermediárias reprovadas: os dois ajustes de
fixture/contrato relatados acima; um worker Vitest encerrado inesperadamente;
e um timeout de 5 s em teste de versões de OS. O BFF passou isoladamente; o
mesmo teste de OS passou em cerca de 1,05 s, sem alteração de expectativa ou
timeout. A execução completa final, sem outros builds/suítes pesadas em paralelo,
aprovou todos os testes habilitados. Nenhum teste foi desabilitado e não se usou
produção, banco de desenvolvimento ou serviço externo para a prova de persistência.

### Critérios de aceite da issue #71

| Critério original | Estado | Evidência |
|---|---|---|
| Rajadas acima do limite retornam HTTP 429 + Retry-After tanto em POST /auth/login direto quanto via POST /api/auth/login no Next.js, antes de executar scrypt. | ATENDIDO | Cotas exatas/concorrência SQL, spies de custo e relay real sobre HTTP. O deployment Next/Vercel continua sujeito à homologação. |
| Tentativas contra e-mails existentes e inexistentes produzem comportamento de limite e mensagens indistinguíveis (sem enumeração). | ATENDIDO | Mesmos 401/429/cotas públicos; diferenças temporais medidas e registradas, sem alegação de tempo constante. |
| Cabeçalhos X-Forwarded-For / X-Real-IP forjados por clientes não confiáveis são ignorados. | ATENDIDO | Resolvedores e HTTP direto/BFF; confirmação da borda real pendente. |
| Usuários distintos atrás do mesmo NAT/BFF não bloqueiam uns aos outros prematuramente; ataque distribuído a uma conta específica aciona apenas o limite temporário dessa conta. | ATENDIDO | Conta/par independentes sob teto de IP; conta compartilhada entre origens e instâncias; sem lockout cadastral. |
| Suítes unitária, E2E e test:persistence:isolated aprovadas sem regressão em login, sessão e logout. | ATENDIDO | 534 unitários, 32 E2E e 515 de persistência aprovados; somente opcionais preexistentes não executados. |

A marcação é de implementação/verificação local; encerramento da issue e
homologação de produção exigem revisão humana e as evidências de infraestrutura
listadas neste contrato. Não se encerram integralmente P-06/DC-07.

### Riscos residuais e ações do desenvolvedor

| Risco / classificação | Impacto | Mitigação atual / encaminhamento |
|---|---|---|
| Abuso distribuído, cardinalidade e rotação IPv6 — ALTA | Sobrecarga agregada de CPU/banco; crescimento/backlog sem teto global. | Três cotas, admissão antes de scrypt, expurgo e métricas de bytes; avaliar proteção de capacidade em issue própria/#108, sem adicionar limites não aprovados. |
| Ataque a conta conhecida e NAT — MÉDIA | Indisponibilidade temporária de login legítimo. | Janelas finitas, sem extensão por rejeição, reset seletivo, teto de IP aprovado; acompanhar na homologação, sem exceções administrativas. |
| Topologia e exposição de segredo — ALTA | Origem incorreta ou falsificada se ingresso/segredos forem comprometidos. | Comparação segura, TLS, peers explícitos, falha fechada e gate do BFF; validar Nginx/Vercel/rede e hardening antes de deploy (#108). |
| Métricas antes do flush / logs externos — MÉDIA | Lacuna de telemetria e retenção externa não demonstrada. | Agregados PostgreSQL por 30 dias, retry de snapshot e logs sem identificadores; operador valida retenção dos provedores. |
| Perda de comunicação após commit de sessão — MÉDIA | Cliente não conhece o resultado confirmado; sessão anterior pode ter sido substituída. | Sessão/reset atômicos, sem retry automático; não prometer entrega HTTP exatamente uma vez. |

Passos restantes do desenvolvedor: revisar migration, diff e este contrato;
provisionar segredos privados e ingresso local conforme as instruções acima;
repetir smoke funcional no ambiente autorizado; obter revisão cruzada e evidências
sanitizadas de homologação. Migração de ambiente compartilhado/produção, commit,
push, PR e deploy dependem de autorização posterior e não foram executados.

**IMPLEMENTAÇÃO CONCLUÍDA COM RESSALVAS.** Componente e verificações locais
concluídos; homologação real e ressalvas operacionais explicitamente pendentes.


Estado anterior à rodada de correções: 54 arquivos rastreados alterados e 18 arquivos novos
da #71 (72 caminhos), além dos quatro não rastreados preexistentes preservados.
`git diff --stat` dos rastreados: 54 files changed, 1515 insertions(+), 65 deletions(-). Os arquivos novos ainda não
rastreados não entram nessa saída; estão incluídos no inventário acima.

## Correções da revisão de engenharia da #71 — 11/12/2026

Escopo autorizado: somente os três achados, suas regressões e documentação.
Esta seção atualiza a conclusão e as evidências da implementação inicial acima.
P-06/DC-07 permanecem parcialmente resolvidas. Não houve alteração de limites,
janelas padrão, admissão atômica, reset seletivo, autorização ou sessões.

### Correção 01 — configuração central (ALTA)

Causa confirmada: `main.ts` não permitia carregar os nove parâmetros novos do
`.env` central, embora `LoginRateLimitConfig` exigisse os segredos no bootstrap.
Incluídos os dois segredos, `AUTH_TRUSTED_PROXIES` e os seis overrides já existentes
na lista de `loadLocalEnv`. A implementação do carregador e sua precedência de
variáveis do processo foram preservadas; não há novo default ou bypass.

`backend/src/main.spec.ts` executa a entrada real `main.ts` com arquivo temporário,
remove os nove parâmetros do ambiente (inclusive os segredos do setup Vitest) e
substitui somente o destino do arquivo e o bootstrap de transporte por uma
validação real de `LoginRateLimitConfig`, sem abrir sockets ou banco. Seis casos
comprovam carregamento antes do bootstrap, precedência, ausência e configurações
inválidas. Não equivale a iniciar uma API real a partir desse fixture.

### Correção 02 — 503 e Retry-After (MÉDIA)

Causa confirmada: `errorResponse` inventava 30 segundos para todo 503 e
descartava prazos válidos do upstream. O relay agora só emite o prazo explícito
recebido; a falha local de origem confiável informa explicitamente 30.
O esclarecimento autorizado está também no Documento 03 §10.1:

| Situação | HTTP | Retry-After |
|---|---:|---|
| Limite atingido | 429 | Preserva inteiro válido do backend. |
| Limitador indisponível, classificado pelo backend | 503 | Preserva 30 do contrato do backend. |
| Origem confiável indisponível no BFF | 503 | 30. |
| 503 legítimo do ingresso | 503 | Preserva o prazo válido autorizado, inclusive 600. |
| Transporte/timeout ou configuração genérica | 503 | Não inventa prazo. |
| Resposta inválida do upstream | 503 | Não inventa prazo. |

Mantidos envelope neutro, no-store, filtro de cabeçalhos/cookies, autenticação
válida, ausência de retry automático e de toast. O prazo inteiro aceito continua
limitado ao intervalo técnico já existente de 1 a 86.400 segundos.
`login-relay.test.mts` separa origem, limitador, ingresso, transporte, timeout,
prazo inválido e resposta inválida. `login-route.interaction.test.tsx` acrescenta
quatro verificações com o route handler POST real e o relay juntos: 429/300,
503/30, 503/600 e transporte sem prazo seguido de sucesso com cookie. Somente o
transporte upstream é fixture; esses testes não representam Vercel/Nginx reais.

### Correção 03 — continuidade do expurgo (MÉDIA)

Causa confirmada: menos exclusões que o tamanho do lote eram interpretadas como
fim de trabalho, inclusive após pular locks de outra instância. A nova migration
incremental `20261211020000_login_purge_continuation` substitui apenas a função
de expurgo, sem editar migrations anteriores ou alterar tabelas/RLS/privilégios.
Mantém os locks, revalidação da expiração, SKIP LOCKED, retenções de 24 h/30 dias
e o limite de 500 por tabela. Consultas EXISTS apoiadas pelos índices de expiração
indicam `remaining`; `contended` sinaliza trabalho ocupado por outra transação.

O contrato e o adaptador exigem esses campos. O serviço continua após progresso
parcial quando há backlog, conclui somente sem trabalho restante, adia contenção
sem progresso para o próximo ciclo e encerra no máximo após 20 chamadas. Cada
chamada confirma sua própria transação curta; não existe transação entre lotes.
Logs distinguem `completed`, `deferred` e `budget_exhausted`, sem identificadores.

Três testes unitários cobrem continuidade, sobreposição/retomada sem spin e
orçamento. Duas regressões PostgreSQL reais usam roles separadas e a capacidade
restrita: 1.251 contadores expirados, lock real e dois ciclos concorrentes; e
10.001 expirados para comprovar exatamente vinte lotes e retomada do último
registro. Ambos preservam contadores ativos; a migration anterior permanece
inalterada. As suítes completas também revalidam grants, owner e ENABLE/FORCE RLS.

### Verificações da rodada de correções

As medições e contagens da seção histórica anterior não são reutilizadas como
evidência de aprovação das correções. Resultados efetivos desta rodada:

| Comando / escopo | Resultado | Contagem / limite |
|---|---|---|
| Backend `npm test -- src/main.spec.ts src/auth/login-telemetry.spec.ts src/auth/login-rate-limit.spec.ts` | **aprovada** | 33 aprovados, zero falhas. |
| Backend `npm run test:persistence:isolated -- --test-file=test/login-rate-limit.persistence.e2e-spec.ts --test-name="backlog\|vinte lotes"` | **aprovada** | 2 aprovados; 21 não selecionados pelo filtro; 62 migrations em PostgreSQL 18 vazio. |
| Frontend `node --test --test-isolation=none src/features/session/services/login-relay.test.mts src/features/session/services/login-service.test.mts` | **aprovada** | 18 aprovados, zero falhas. |
| Frontend `npm run test:interaction -- src/features/session/components` | **aprovada** | 28 aprovados, incluindo quatro do route handler. |
| Backend `npm test` | **aprovada** | 543 aprovados, zero falhas, 1 opcional não executado. |
| Backend `npm run test:e2e` | **aprovada** | 32 aprovados. Tentativa inicial no sandbox: 25 aprovados/7 falhas por acesso a sockets; repetição autorizada com HTTP/SMTP locais: zero falhas. |
| Backend `npm run test:persistence:isolated` | **aprovada** | 517 aprovados, zero falhas, 1 smoke opcional não executado; 23 arquivos, 62 migrations, 200,34 s. Contêiner/volume descartáveis removidos ao terminar. |
| Frontend `npm test` | **aprovada** | 196 Node + 363 interação = 559 aprovados, zero falhas. |
| Backend/frontend `npm run lint` | **aprovada** | Sem erros. |
| Backend/frontend `npm run typecheck` | **aprovada** | Sem erros. |
| Backend `npm run build` | **aprovada** | Prebuild Prisma e compilação Nest concluídos. |
| Frontend `npm run build` | **aprovada** | Compilação, TypeScript e geração das 34 páginas concluídas na repetição autorizada. |
| Backend `npm run prisma:validate` | **aprovada** | Schema válido; SQL incremental também aplicado nas duas execuções descartáveis. |
| Smoke HTTP com Next dev local e upstream HTTP sintético | **aprovada** | 7 cenários em `localhost`: 429/301, 503/30, 503/600, rede sem prazo, resposta inválida sem prazo, sucesso com cookie e origem confiável ausente 503/30. Uma chamada upstream por tentativa encaminhada; nenhuma na falha local de origem. |
| `git diff --check` e whitespace dos arquivos novos da #71 | **aprovada** | Sem erros. |

O sandbox bloqueou inicialmente o daemon Docker (Access denied); a repetição
autorizada criou somente projetos/volumes descartáveis. O build frontend também
encontrou EPERM ao criar um diretório em `.next` no sandbox; sua repetição passou.
Nenhum teste legítimo
foi desabilitado ou teve expectativa flexibilizada para contornar esses bloqueios.

O smoke iniciou o CLI Next dev instalado (`node node_modules/next/dist/bin/next
dev --hostname 127.0.0.1 --port <porta efêmera>`) e um servidor HTTP de fixture
em loopback, com segredos sintéticos privados somente nesses processos. Exerceu
o POST por HTTP, sem substituir a implementação do route handler/relay. Upstream
e sucesso/cookie eram sintéticos; não é autenticação real nem homologação de
provedores. Os processos criados foram encerrados ao final. A tentativa inicial
com URL/Origin `127.0.0.1` recebeu `ORIGIN_NOT_ALLOWED`/403 sem atingir upstream;
o smoke foi repetido com `localhost`, compatível com a origem interna do Next
dev observado. O controle de Origin não foi alterado; outros hosts e a topologia
real continuam sujeitos à validação própria.

### Estado do Git e encaminhamento das correções

Branch preservada: `feat/issue-71-login-rate-limit`; base/HEAD
`9780dec564dc9c4ee52f8ee0b1fd4d9b92e7a6ba`, sem staged changes. Nesta rodada foram
alterados/adicionados somente os 13 caminhos abaixo:

```text
backend/src/main.ts
backend/src/main.spec.ts
backend/src/auth/login-telemetry.ts
backend/src/auth/login-telemetry.spec.ts
backend/src/auth/login-rate-limit.repository.ts
backend/src/auth/prisma-login-rate-limit.repository.ts
backend/test/login-rate-limit.persistence.e2e-spec.ts
backend/prisma/migrations/20261211020000_login_purge_continuation/migration.sql
frontend/src/features/session/services/login-relay.ts
frontend/src/features/session/services/login-relay.test.mts
frontend/src/features/session/components/login-route.interaction.test.tsx
docs/arquitetura/03-arquitetura-tecnica-v1.4.md
backend/src/auth/AUTENTICACAO.md
```

Os quatro arquivos preexistentes não relacionados foram comparados por SHA-256
com o início da rodada e preservados, assim como a migration original de login.
Nenhum manifesto/lock de dependências, README ou arquivo `.github/` foi alterado.
O working tree contém a implementação inicial e estas correções, ainda sem commit.
Os três achados ficam **CORRIGIDOS E VALIDADOS** no alcance local das evidências
acima. **PRONTO PARA REVISÃO FINAL**, preservadas as pendências externas abaixo.

### Pendências preservadas

Vercel, Nginx, firewall, rede Docker/peers e logs externos não foram homologados.
O PostgreSQL das regressões é descartável; não houve migração de ambiente
compartilhado ou produção. A rotação de HMAC, capacidade de produção, retenção
jurídica definitiva e revisão humana continuam nos marcos já definidos.
Não houve commit, push, merge, PR ou deploy.

## Revisão de desenvolvimento local isolado — Issue #71 (12/12/2026)

Autorização técnica expressa de Matheus Pereira da Silva (@omaatheus) para
remover a dependência de proxy reverso externo (`local-login-proxy.mjs`,
mantido fora do repositório) no desenvolvimento local cotidiano, preservando
integralmente os controles da #71 em testes de segurança, homologação e produção.

### Decisão, restrições e garantias preservadas

- **Configuração privada `LOGIN_RATE_LIMIT_ENABLED`:** `true` por padrão quando
  omitida; nunca exposta com `NEXT_PUBLIC_` nem em `next.config.env`; jamais
  controlável por parâmetros HTTP, cabeçalhos, cookies ou payload do navegador,
  sem desativação dinâmica por requisição.
- **Isolamento multicamadas (além de `NODE_ENV`):** `LOGIN_RATE_LIMIT_ENABLED=false`
  só é aceito quando backend e BFF comprovam simultaneamente:
  1. `NODE_ENV` ausente, `development` ou `test`, sem variáveis de runtime
     gerenciado (`VERCEL`, `VERCEL_ENV`, `AWS_*`, `ECS_*`, `KUBERNETES_*`);
  2. ausência de `AUTH_TRUSTED_PROXIES`, `BFF_IP_SOURCE`,
     `BFF_IP_TOPOLOGY_VERIFIED=true` e `AUTH_COOKIE_SECURE=true`;
  3. no backend, `DATABASE_URL` (e `MIGRATION_DATABASE_URL`, se definida no
     processo) apontando para loopback (`localhost`, `127.0.0.1` ou `[::1]`) e
     banco local `korus_dev` (ou `korus_test*`) com `korus_runtime`;
  4. `AUTH_TRUSTED_ORIGINS` não vazia e composta exclusivamente por origens
     `http://` em loopback, `KORUS_BACKEND_URL`/`KORUS_PUBLIC_BACKEND_URL` (e
     `CONVITE_ACTIVATION_URL`, se definida) em `http://` loopback, origem da
     requisição do BFF em `http://` loopback e peer TCP do backend em loopback
     (`127.0.0.1` ou `::1`).
- **Desacoplamento seguro do recibo de admissão:** quando `enabled=false` nesse
  ambiente isolado, o BFF não envia cabeçalhos `X-Korus-Bff*` nem inventa IP;
  `LoginOrigin` continua rejeitando reivindicações `X-Korus-Bff*` com 403 e
  peers externos com 503; `LoginRateLimitService.admit` retorna `null` sem tocar
  em `login_limites`/`login_admissoes`; e `PrismaAuthRepository.criarSessao`
  utiliza `public.korus_auth_login(UUID, UUID, TEXT)` já existente e concedida a
  `korus_runtime` (`NOBYPASSRLS`), sem migration complementar. Quando
  `enabled=true`, `PrismaAuthRepository` recusa recibo nulo e exige
  `public.korus_auth_login_limitado`.
- **Diagnóstico de inicialização:** `StartupConfigurationError` e
  `{ abortOnError: false }` no bootstrap do backend exibem mensagens objetivas
  indicando qual variável obrigatória está ausente ou inválida, sem revelar
  valores, URLs privadas, credenciais ou stack traces; falhas inesperadas
  continuam mascaradas. P-06 e DC-07 permanecem parcialmente resolvidas.
