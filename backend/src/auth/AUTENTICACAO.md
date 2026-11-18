# Autenticação e sessões — Sprint 01

## Contrato HTTP

- `POST /auth/login`: JSON `{ "email": "...", "senha": "..." }`; sucesso 200 com `usuarioId`, `perfil`, `empresaId`, `filialId` e cookie. Campos adicionais são rejeitados (400). E-mail é aparado, sem alterar a comparação exata já usada pela identidade existente.
- `GET /auth/session`: protegido por `SessionGuard`; retorna os identificadores validados e `nome`, obtido do cadastro do próprio usuário (200). Para Administrador e Operacional também inclui a apresentação empresarial já autorizada (`empresaNomeFantasia` e `filiaisAtivas`). O nome serve apenas para apresentação, nunca para autorização. Não há hash/token no corpo.
- `POST /auth/logout`: valida e revoga atomicamente; sucesso 204. Cookie ausente, inválido, revogado ou expirado retorna 401. Toda chamada de logout remove o cookie; repetições não alteram o histórico nem restauram acesso.
- Falhas de login, incluindo estado/vínculo não permitido, usam o mesmo 401: `E-mail ou senha inválidos.`. Indisponibilidade de persistência retorna 503 sem SQL, parâmetros ou detalhes internos.
- `SessionGuard` autentica e revalida conta, perfil, empresa e filial operacional. Endpoints de negócio continuam responsáveis pela autorização do caso de uso. `identidade.empresaId` é a fonte confiável para `TenantTransactionExecutor`, que aplica RLS na mesma transação/conexão. Super Admin recebe empresa/filial nulas; autenticar não lhe concede acesso operacional.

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

Inspeção: frontend usa dados locais; não há proxy/rewrites API ou origens integradas previamente definidas. O esquema implementado atende ao cenário same-site autorizado. Deployment deve configurar URLs, HTTPS e origens reais; frontend cross-origin **same-site** precisa `credentials: 'include'`. Se o deployment for cross-site, esta entrega não define política para isso: `Lax` não deve ser trocado silenciosamente por `None`; será necessária decisão explícita sobre CSRF/cookies.

## Rastreabilidade e verificação

RF-019, RF-022–026, RF-030–035; RN-021–026, RN-029–034, RN-037–039; RNF-010–012, RNF-015–017; CA-10–13, CA-16–18. RF-173/RN-215/CA-93 fundamentam o registro de login. Convites, reset, gerenciamento de sessões alheias e UI não integram esta issue.

No diretório `backend`, executar `npm test`, `npm run test:e2e`, `npm run test:persistence:isolated`, `npm run lint`, `npm run typecheck`, `npm run build` e `npm run prisma:validate`. A suíte isolada usa Docker/PostgreSQL 18, roles separadas, migrations reais em banco vazio e remove apenas seu contêiner/volume descartáveis ao terminar. `git diff --check` verifica o diff. Os testes não usam SQLite para comprovar persistência ou concorrência.

Para usar localmente: configurar o `.env` único da raiz com DATABASE_URL de runtime, MIGRATION_DATABASE_URL de migrador e origens explícitas; aplicar `npm run prisma:migrate:deploy`; iniciar a API. É necessária uma conta previamente habilitada com credencial scrypt: esta issue não cria credenciais de acesso padrão nem fluxo de ativação. Políticas de senha/rate limit/lockout e deployment permanecem fora das decisões desta issue.
