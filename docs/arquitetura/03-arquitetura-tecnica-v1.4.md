# Korus — Documento 03: Arquitetura Técnica

**Versão:** 1.15 — Orçamentos comerciais, Bloco B (#159, #169)
**Revisão 1.15:** incorpora ORC-42 a ORC-60 e ORC-64 e as extensões de Vendas e Caixa para conversão integral.
**Revisão 1.14:** incorpora as garantias técnicas de ORC-01–41 e ORC-61–64 para A, sem alterar os contratos de Vendas.
**Revisão 1.13:** incorpora as decisões técnicas da #76 no alcance do marco zero da #140.
**Revisão 1.12 (21/12/2026):** consolida as garantias do MOD-01 funcionalmente aprovadas por Matheus Pereira da Silva para a #137. Revisão técnica de Pedro Hayashida pendente.
**Revisão 1.11:** revisão arquitetural autorizada por Matheus Pereira da Silva (@omaatheus) em 12/12/2026 para remover a dependência de proxy externo no desenvolvimento local isolado via `LOGIN_RATE_LIMIT_ENABLED`, mantendo a proteção habilitada por padrão e obrigatoriamente ativa em homologação e produção, além de diagnóstico determinístico de configuração na inicialização. DC-07 permanece parcialmente resolvida.
**Revisão 1.10:** AUD-01–06 aprovadas funcionalmente por Matheus Pereira da Silva (@omaatheus) em 11/12/2026. Adequações e testes locais registrados na MVP-10; validação jurídica/de privacidade e revisão cruzada de Pedro Hayashida não presumidas.
**Revisão 1.9:** política funcional e técnica aprovada por Matheus Pereira da Silva (@omaatheus) em 05/12/2026; revisão cruzada de Pedro Hayashida (@Hayasshida) prevista, sem aceite presumido. DC-07 parcialmente resolvida no recorte especificado; implementação e testes na MVP-03B (#71), sem homologação atestada.
**Revisão 1.8:** VND-01 a VND-09 aprovadas funcionalmente por Matheus Pereira da Silva em 05/12/2026; revisão cruzada de Pedro Hayashida confirmada pelo responsável funcional nesta solicitação. As adaptações técnicas descritas não foram implementadas ou testadas nesta issue.
**Revisão 1.7:** permissões de envio e retorno de prestador externo aprovadas pelo responsável em 13/11/2026; preserva as decisões arquiteturais da versão 1.6.
**Adendo CSV:** autorizado pelo responsável nesta solicitação em 25/10/2026.
**Data de confirmação:** 21/09/2026  
**Data de revisão normativa:** 21/12/2026
**Adendo DC-01:** aprovado pela equipe em 23/10/2026, referente à Issue #53
**Adendo DC-10:** decisões de locais físicos aceitas pela equipe e procedimento de reconciliação confirmado por Pedro em 23/10/2026, referentes às issues #62/#55.
**Consolidação S04-01 (DC-06):** especificação funcional de OS aprovada por Matheus Pereira da Silva em 04/11/2026, com readequação do rito de aceite e aprovação expressa dos cinco parâmetros residuais em 05/11/2026 (dispensada nova aprovação de Moretto e Hayashida; revisão técnica nas issues de implementação).
**Equipe:** LTD.2026.2-031  
**Status:** arquitetura aprovada pela equipe; DC-01 complementada; DC-10 incorporada conforme LF-01/RC-01; DC-06 e DC-05 resolvidas documentalmente; DC-07 parcialmente resolvida documentalmente pela MVP-03A; DC-08 com decisão funcional aprovada e evidências técnicas locais na MVP-10, sem homologação de produção; demais pendências controladas

> Este documento registra a arquitetura aprovada do MVP. A equipe confirmou o banco PostgreSQL compartilhado para Super Admin e sistema e o uso de NestJS com Fastify. A aprovação documental não autoriza implementação nem encerra pendências não relacionadas. A revisão 1.5 complementa a 1.4 com DC-10, preservando o Documento 02 como fonte funcional e os IDs anteriores. O nome histórico do arquivo é mantido para preservar os links existentes; a versão normativa é a declarada neste cabeçalho.

## Adendo técnico CSV-01 — importação de produtos (#59)

Complemento autorizado por Pedro em 25/10/2026, no alcance da solicitação #59,
sem substituir NestJS, Fastify, Prisma, PostgreSQL ou RLS. A revisão 1.6 preserva
a 1.5 e o nome histórico do arquivo; demais decisões e pendências permanecem.

- CSV textual UTF-8 via JSON, até 1.000.000 bytes e 500 registros. Limite HTTP/BFF
  específico de 6.100.000 bytes cobre o escape JSON. Parser valida aspas,
  cabeçalhos e quantidade de colunas; não executa conteúdo. Não há dependência nova.
- Prévia e confirmação usam o executor autenticado existente. Empresa, filial
  ativa e perfil são derivados/revalidados no backend na mesma transação/conexão
  do contexto RLS. Categorias ausentes exigem a permissão administrativa vigente.
- Produtos, categorias novas, auditoria e recibo são gravados no mesmo callback
  transacional. Erro causa rollback integral; não há escrita de unidades/estoque.
- Advisory lock transacional por empresa coordena importações e mutações de
  categorias. Produtos existentes são bloqueados em ordem de ID. Hash de revisão
  inclui o estado anterior; mudança concorrente invalida a confirmação.
- `importacoes_produtos` guarda SHA-256 de CSV/mapeamento canônico por empresa e
  filial, com chave composta, FK da filial e RLS forçada. Runtime tem somente
  SELECT/INSERT com contexto válido. O recibo impede reexecução concorrente e após
  timeout; não armazena conteúdo/nome do arquivo, credenciais ou tokens.
- Exportação lê o conjunto de produtos sem paginação por OFFSET e inclui IDs e
  categorias. Neutraliza fórmulas com apóstrofo e permite reimportação reversível.
  React apresenta texto escapado; motivos públicos por linha são explicitamente
  permitidos e não revelam registros alheios. Não há exportação de erros nesta fase.
- Testes verificam atomicidade, preservação de vazios, limite de 500 registros,
  reenvio concorrente, revisão desatualizada, rollback de auditoria, perfis,
  isolamento RLS e a integração serviço frontend → BFF → HTTP → PostgreSQL.

Contrato: [CSV de produtos](../../backend/src/produtos/CONTRATOS.md). O adendo
registra a autorização desta tarefa, sem ampliar o estado de aprovação das
demais decisões normativas.

## 1. Objetivo, fontes e precedência

Definir componentes, limites dos módulos, segurança, persistência, consistência, implantação e critérios de verificação para o Korus, ERP modular multi-tenant de varejo especializado, incluindo telefonia e assistência técnica.

- **Documento 01 — Visão e Escopo:** define o produto e o limite do MVP.
- **Documento 02 — Catálogo de Requisitos vigente:** fonte normativa de RF, RN, RNF e CA, incluindo LF-01, RC-01, CSV-01, VND-01–09, AUD-01–06, LOGIN-RL-01 e [MOD-01](../requisitos/02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138). P-07, P-08 e P-11 estão resolvidas nos respectivos alcances documentados, P-04 está resolvida documentalmente e P-06 permanece parcialmente resolvida. As demais pendências mantêm seus marcos.
- **Documento 03:** define meios técnicos, sem alterar decisões funcionais. Documentos históricos de Super Admin não prevalecem sobre o Documento 02.
- **`AGENTS.md` e estrutura real do repositório:** serão inspecionados antes da implementação, sem presumir seu conteúdo atual.

Divergências entre arquitetura e requisitos deverão ser registradas e deliberadas; não serão corrigidas silenciosamente por código.

## 2. Escopo preservado

O catálogo preserva os 11 domínios do MVP original. MOD-01 introduz o contrato de habilitação técnica por empresa e os agrupamentos Plataforma, Negócio e Integrações. Assinaturas administrativas preservam o recorte do Domínio 11 e suas pendências próprias. Contratação e cobrança por módulos ficam fora da fundação modular.

Permanecem fora do MVP original o acesso do Super Admin a dados operacionais e a registros individuais de filiais, integração bancária, boletos, registro de pagamentos de assinaturas, inadimplência e bloqueio financeiro automático, cálculo de lucro, margem e comissão, geração/impressão de códigos de barras, compras de fornecedores e autenticação forte do cliente por link de OS. Emissão fiscal, antes excluída, passa a objetivo de evolução a especificar, assim como as capacidades de encomendas e entregas e o fluxo novo de orçamentos. RF-193 e RF-194 continuam reservados/cancelados. Os perfis seguem restritos a Super Admin, administrador da empresa e operacional.

Enxugar este documento não reduz os fluxos obrigatórios do Documento 02: especificações de estados serão produzidas antes dos módulos correspondentes. A matriz de campos cadastrais editáveis por perfil foi formalizada no Documento 02, seção 4.1, pela decisão da Sprint 02.

## 3. Decisões arquiteturais aprovadas

| ID | Decisão | Estado |
|---|---|---|
| DA-01 | Backend como monólito modular NestJS com adaptador HTTP Fastify | Aprovada; Fastify confirmado em 21/09/2026 |
| DA-02 | PostgreSQL compartilhado para Super Admin e sistema, com `empresa_id` e Row-Level Security (RLS) para dados de tenant | Aprovada e reconfirmada em 21/09/2026 |
| DA-03 | Sessões opacas persistidas no PostgreSQL | Aprovada |
| DA-04 | Prisma e migrações versionadas | Aprovada |

Frontend: Next.js, React e TypeScript, preservando a organização por funcionalidades existente, após inspeção. O backend NestJS utilizará o adaptador `@nestjs/platform-fastify` e o servidor HTTP Fastify, em vez do adaptador Express. Integrações HTTP, plugins, uploads, cookies e testes deverão ser compatíveis com Fastify. PostgreSQL 18 e Docker são referências de arquitetura; a compatibilidade técnica foi verificada na inspeção DC-09. A prova de integração real permanece condicionada às etapas próprias de persistência. Não exigir microserviços, Kubernetes ou mensageria externa no MVP.

## 4. Componentes e organização

```text
Navegador / página pública limitada de autorização de OS
                       |
                     HTTPS
                       |
              Frontend Next.js
                       |
                   API HTTP
                       |
       Backend NestJS modular + Fastify
                       |
                Prisma / SQL
                       |
          PostgreSQL compartilhado
          (restrições, RLS, sessões)

Integrações do backend: e-mail e armazenamento controlado de arquivos.
```

O frontend apresenta dados, formulários e estados de interface; não acessa o banco nem decide autorizações, saldos ou conclusões de operações. O backend valida entrada, identidade, permissão, estado e regras de negócio. O banco reforça integridade e isolamento.

A organização em Plataforma, Negócio e Integrações define responsabilidades no monólito. Preservar a estrutura existente em `frontend/src/`, `backend/src/` e `backend/prisma/`, com evolução incremental por issue. O bootstrap usa `FastifyAdapter`. Controllers tratam HTTP, serviços de aplicação coordenam transações, regras de domínio validam transições e componentes de persistência encapsulam consultas. Cada módulo expõe serviços e contratos internos, com dependências acíclicas, e efetua as mutações de suas entidades. Vendas e OS delegam alterações de estoque ao módulo proprietário. Auditoria é transversal. Usar contratos internos na mesma transação quando o fluxo exigir atomicidade.

### 4.1. Programação Orientada a Objetos no backend

O backend deverá aplicar Programação Orientada a Objetos (POO) no monólito modular NestJS, sem alterar as decisões arquiteturais aprovadas. Essa diretriz orienta a implementação e coexiste com o desenvolvimento orientado por especificações (SDD), que organiza o processo de definição e validação do produto.

- Classes deverão ter responsabilidades bem definidas e dependências explícitas.
- Estado e comportamento deverão ser encapsulados quando isso proteger invariantes ou representar conceitos do domínio; não criar objetos ou camadas sem necessidade concreta.
- Controllers deverão limitar-se ao transporte HTTP e à delegação. Regras de negócio permanecerão em serviços de aplicação e componentes de domínio, enquanto o acesso a dados será encapsulado por componentes de persistência.
- Dependências deverão ser fornecidas pela injeção de dependências do NestJS, evitando instanciação direta de colaboradores dentro das classes consumidoras.
- Interfaces e contratos deverão existir quando houver uma fronteira real, necessidade de substituição ou desacoplamento verificável, sem abstrações preventivas vazias.
- Composição será preferida a hierarquias de herança artificiais.
- Componentes deverão permitir testes isolados de regras e testes de integração das fronteiras técnicas.

Essas orientações preservam NestJS com Fastify, PostgreSQL compartilhado com RLS, Prisma, sessões opacas e auditoria transacional. Elas não exigem novos frameworks, padrões arquiteturais adicionais ou camadas além das justificadas por cada caso de uso.

## 5. Isolamento, perfis e filiais

A empresa é o tenant; a filial é seu recorte operacional. Entidades operacionais incluem `empresa_id` e, quando aplicável, `filial_id`. Chaves estrangeiras, restrições e índices devem impedir relações cruzadas entre empresas. O `empresa_id` autoritativo provém de identidade/contexto validado, não de parâmetro arbitrário do cliente.

**RLS:** cada consulta protegida deve ocorrer com contexto de tenant estabelecido na mesma transação/conexão, por exemplo via variável transacional do PostgreSQL. Consultas sem contexto válido falham de modo seguro. Não usar variável de sessão persistente que possa vazar entre requisições pelo pool. Um middleware HTTP isolado não comprova contextualização das consultas Prisma; o acesso deve ser encapsulado e testado, inclusive para SQL explícito.

Credenciais de aplicação, migração e administração são distintas. A aplicação não será superusuária, proprietária com contorno indevido ou portadora de `BYPASSRLS`. Políticas e `FORCE ROW LEVEL SECURITY`, quando aplicáveis, serão verificadas com credenciais reais do runtime. RLS complementa, mas não substitui, autorização por perfil, filial, estado e atribuição.

- **Super Admin:** apenas APIs administrativas permitidas; acesso a contagem agregada de filiais, não a seus registros individuais ou dados operacionais. Não usar conexão privilegiada genérica para contornar o limite.
- **Administrador:** operações da própria empresa; escrita na filial ativa selecionada; contexto “todas as filiais” exclusivamente de leitura e limitado às filiais ativas.
- **Operacional:** vinculado a uma única filial, com acesso limitado a ela; atribuição de técnico é condição de execução, não quarto perfil.
- **Filial inativa:** sem acesso ordinário. Exceção restrita: somente administrador da própria empresa pode confirmar ou recusar transferência preexistente enviada antes da inativação, por caso de uso específico, sem acesso geral à filial. Confirmação credita uma vez; recusa mantém trânsito; ambas são atômicas, idempotentes e auditadas, sem reativação implícita.

A criação da empresa e da primeira filial é atômica; deve sempre existir pelo menos uma filial ativa. Inativação, bloqueios e transferência de operacional revogam sessões pertinentes. Operações concorrentes devem preservar essas invariantes.

### 5.1. Campos cadastrais e invariantes de edição

A Empresa possui identidade cadastral própria, persistida por `razaoSocial`, `nomeFantasia`, `cnpj` da matriz e `status`. O Super Admin cria e administra esses campos; o Administrador da Empresa somente os visualiza. `id`, `createdAt` e `updatedAt` são técnicos e não são livremente editáveis.

Cada Filial mantém seu próprio `cnpj` e possui `nome`, `endereco`, `contato` e `ativa`, além de `id`, `empresaId`, `createdAt` e `updatedAt`. Durante o onboarding, o Super Admin manipula os dados da primeira Filial; após o onboarding, não administra Filiais individualmente. O Administrador da Empresa administra os dados da própria empresa, inclusive o CNPJ de Filial, respeitando a raiz da Empresa.

No onboarding, Empresa e primeira Filial são criadas na mesma transação. A primeira Filial pode compartilhar exatamente o CNPJ da Empresa, mas apenas uma Filial pode fazê-lo; as demais Filiais utilizam CNPJ próprio da mesma raiz da Empresa. A regra de raiz também se aplica a alterações: o Administrador não altera o CNPJ da Empresa, e Filiais com CNPJ próprio não podem ser alteradas para outra raiz. Se existirem Filiais com CNPJ próprio, a Empresa não pode mudar para outra raiz. A criação ou alteração conjunta da Empresa e da unidade-matriz que compartilha seu CNPJ deve ser atômica. A validação ocorre no backend; o detalhamento funcional permanece no Documento 02, seção 4.1.

## 6. Autenticação e segurança

E-mail globalmente único; login por e-mail e senha, com identificação prévia da empresa sem enumeração de contas. Senhas armazenadas com hash apropriado, jamais em texto puro. Sessões utilizam tokens opacos aleatórios enviados por cookie protegido em HTTPS; somente hash do token é persistido. Validar sessão, conta, empresa, perfil e filial no backend.

Uma única sessão válida por usuário. Novo login revoga a anterior em operação serializada; logout e eventos de bloqueio, transferência do operacional e inativação de sua filial revogam sessões. Reativação não restaura sessões antigas. Expiração por **15 minutos de inatividade**, controlada no backend e segura sob concorrência.

Convites e redefinições usam tokens aleatórios, armazenados por hash, com expiração e uso único. Aplicar proteção contra enumeração, limitação de tentativas, validação de entrada, proteção CSRF adequada ao uso de cookies, CORS restritivo, limites de upload e exclusão de segredos de logs e auditoria. Parâmetros concretos ainda não aprovados seguem DC-07/P-06: detalhar antes dos fluxos afetados e revisar antes da produção.

A página pública de autorização de OS usa token limitado e expirável; abertura do link não é consentimento, nem autenticação forte, nem acesso ao sistema. A decisão explícita precisa referenciar a versão vigente da proposta.

### 6.1. LOGIN-RL-01 — identidade e topologia confiável (MVP-03A)

Fonte funcional única dos limites, janelas e critérios: [Documento 02, adendo LOGIN-RL-01](../requisitos/02-catalogo-de-requisitos.md#adendo-normativo-login-rl-01--rate-limit-de-login-mvp-03a-05122026). Aprovação funcional e técnica de Matheus Pereira da Silva (@omaatheus) em 05/12/2026; revisão cruzada de Pedro Hayashida (@Hayasshida) prevista. Compatibilidade com NestJS/Fastify, PostgreSQL/Prisma/RLS e sessões identificada por inspeção estática, sem implementação ou homologação. [Auditoria e evidências locais](../../backend/src/auth/AUTENTICACAO.md#auditoria-mvp-03a--05122026).

**Identidade.** Aplicar `trim()` ao e-mail conforme o login vigente, sem lowercase, folding Unicode ou consulta prévia de existência. HMAC-SHA256 com segredo exclusivo do rate limit sobre e-mail normalizado e IP canonicalizado; usar domínios de chave distintos e combinação com codificação inequívoca (por exemplo, campos com tamanho explícito), sem concatenação livre. Representações equivalentes de IPv6, IPv4 e IPv4 mapeado em IPv6 convergem; não agrupar automaticamente endereços diferentes por prefixo. Senhas, tokens, e-mails/IPs em texto puro e segredos não entram nos contadores ou na telemetria. HMAC é pseudonimização.

**Topologia prevista, ainda não comprovada em produção:** navegador → Vercel/Next.js BFF → HTTPS/Nginx → NestJS/Fastify → PostgreSQL; API direta → HTTPS/Nginx → mesmo backend/banco. O relay Next.js está versionado; Nginx aparece como pré-requisito em `deploy/production/README.md`, sem arquivo de configuração versionado. O Compose candidato publica API apenas em `127.0.0.1:3333` e não publica PostgreSQL; a rede chamada `internal` usa driver bridge, sem `internal: true`. O bootstrap escuta `0.0.0.0` no contêiner e instancia `FastifyAdapter()` sem `trustProxy`. Isso não comprova firewall, portas, TLS ou proxies reais.

**API direta.** Usar a origem efetivamente observada pelo ingresso confiável. Nginx deve sanitizar/sobrescrever os cabeçalhos de IP destinados ao backend, ignorando valores arbitrários do cliente. Não usar indiscriminadamente `$proxy_add_x_forwarded_for`, que anexa a origem ao conteúdo recebido. Se houver CDN/load balancer antes do Nginx, validar sua lista de origens e regras de substituição antes de usar realip. Fastify deve ficar restrito aos componentes autorizados, inclusive pelo caminho interno Docker; a confiança em proxy deve abranger somente endereços/hops explicitamente validados, nunca `trustProxy: true` genérico. O endereço visto no socket do Fastify pode ser o proxy/gateway Docker, não o navegador.

**BFF.** Na infraestrutura Vercel validada, obter o IP definido pela plataforma, canonicalizar e construir novos cabeçalhos server-to-server. Não copiar os cabeçalhos reservados que o navegador enviar. Autenticar a comunicação por segredo compartilhado privado e HTTPS; nome conceitual aprovado `BFF_PROXY_SECRET`, nome definitivo conforme convenções do projeto. Nunca `NEXT_PUBLIC_`, cookie, resposta ao navegador ou log; independente do segredo HMAC. O backend autentica o BFF antes de aceitar o IP encaminhado; Origin/CORS não autenticam serviços. Requisição que se apresente como BFF sem autenticação válida deve ser rejeitada sem degradar silenciosamente para o caminho direto. Marcadores/cabeçalhos reservados precisam sobreviver ao ingresso apenas pelo contrato autenticado; o caminho direto não pode fornecer a própria origem por esses campos. As duas vias derivam as mesmas chaves para a mesma origem/conta. Não usar IP de saída da Vercel como fallback coletivo nem aplicar nele um limite Nginx baixo. Nginx é proteção complementar; novos limites de borda exigem justificativa e aprovação.

**Semântica dos provedores, consultada em 05/12/2026.** A [Vercel](https://vercel.com/docs/headers/request-headers#x-forwarded-for) documenta sobrescrita de `x-forwarded-for` para evitar spoofing e exceção de Trusted Proxy Enterprise; `x-vercel-forwarded-for` é descrito como equivalente, com ressalva a proxies adicionais. Isso fundamenta uma fonte candidata dentro da Function, não confiança no mesmo cabeçalho recebido pela API pública nem prova da configuração deste projeto. O [Fastify](https://fastify.dev/docs/latest/Reference/Server/#trustproxy) tem confiança desativada por padrão e permite restrição por IP/CIDR/função; ativá-la amplia confiança nos cabeçalhos encaminhados. No [Nginx realip](https://nginx.org/en/docs/http/ngx_http_realip_module.html), `set_real_ip_from` delimita origens confiáveis; o [módulo proxy](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header) permite substituir cabeçalhos. As versões e a cadeia efetiva ainda precisam de validação.

**Deliberação pendente antes da implementação afetada.** Recomenda-se 403 neutro e `no-store` para tentativa de se apresentar como BFF com segredo ausente/inválido; 503 neutro e `no-store` quando IP confiável estiver ausente/inválido ou a topologia não puder ser verificada, sem lookup/scrypt ou fallback. São recomendações, não novos contratos aprovados; mensagem, código público, cabeçalhos e eventual prazo de repetição desses casos precisam de decisão do responsável. Cabeçalhos duplicados, listas, portas e zone IDs devem ter parsing estrito e tratamento deliberado. A rejeição segura e a proibição de confiar em IP arbitrário já estão aprovadas. Nenhuma escolha silenciosa autoriza contornar essa pendência.

**Complementação aprovada na solicitação MVP-03B (#71), 11/12/2026:** para a implementação, a deliberação de falha do parágrafo anterior passa a ser: 403 neutro para comunicação que reivindica BFF sem autenticação válida; 503 neutro com `Retry-After: 30` para origem confiável indisponível/inválida ou persistência indisponível; 429 para limite. Login usa `Cache-Control: no-store`. Cabeçalhos arbitrários diretos são ignorados; configuração obrigatória inválida/ausente fecha a operação. Não há fallback, segredo público ou autenticação sem limite. Duplicatas, listas, portas e zone IDs não são IPs aceitos no contrato autenticado. A aprovação permite desenvolver/testar localmente antes da prova da topologia; produção continua dependente das evidências de §11.1. Contrato e componentes efetivos: [MVP-03B](../../backend/src/auth/AUTENTICACAO.md#implementação-mvp-03b--issue-71-11122026). P-06/DC-07 permanecem parcialmente resolvidas e nenhuma revisão cruzada é presumida.

**Revisão de desenvolvimento local isolado (#71), 12/12/2026:** autorizada por Matheus Pereira da Silva (@omaatheus) para eliminar a dependência de proxy externo (`local-login-proxy.mjs`) no desenvolvimento cotidiano com Next.js. Introduz-se `LOGIN_RATE_LIMIT_ENABLED` (privada no servidor, nunca `NEXT_PUBLIC_`), habilitada por padrão (`true` quando omitida) e obrigatória em homologação, ambientes compartilhados e produção. `LOGIN_RATE_LIMIT_ENABLED=false` só é aceito quando backend e BFF validam cumulativamente sinais independentes de isolamento local (sem depender apenas de `NODE_ENV`): `NODE_ENV` ausente/`development`/`test`, ausência de variáveis de plataforma gerenciada (`VERCEL`, `VERCEL_ENV`, `AWS_*`, `ECS_*`, `KUBERNETES_*`), ausência de `AUTH_TRUSTED_PROXIES`, `BFF_IP_SOURCE`, `BFF_IP_TOPOLOGY_VERIFIED=true` e `AUTH_COOKIE_SECURE=true`, `DATABASE_URL` (e `MIGRATION_DATABASE_URL`, se presente) em loopback (`localhost`/`127.0.0.1`/`[::1]`) apontando para `korus_dev` (ou banco descartável `korus_test*`), `AUTH_TRUSTED_ORIGINS` preenchida exclusivamente com origens `http://` em loopback, URLs de backend/ativação restritas a `http://` em loopback e peer TCP loopback no backend. Quando `false` nesse ambiente isolado, o BFF encaminha `POST /auth/login` apenas com `Content-Type` e `Origin`, sem inventar IP e sem cabeçalhos `X-Korus-Bff*`; reivindicações `X-Korus-Bff*` continuam rejeitadas com 403; e a criação de sessão reutiliza `public.korus_auth_login(UUID, UUID, TEXT)` já existente sob `korus_runtime` (`NOBYPASSRLS`) e `ENABLE`/`FORCE RLS`, sem nova migration. Com `enabled=true`, `PrismaAuthRepository` exige recibo não nulo e `public.korus_auth_login_limitado`. O bootstrap do backend reporta falhas determinísticas de configuração (`StartupConfigurationError` com `{ abortOnError: false }`) indicando a variável ausente/inválida sem expor valores, URLs, credenciais ou stack traces. DC-07/P-06 permanecem parcialmente resolvidas.

## 7. Persistência, transações e concorrência

Prisma é a interface principal; SQL parametrizado pode implementar RLS, restrições, bloqueios e operações críticas não expressas adequadamente pelo ORM. Não disponibilizar cliente Prisma irrestrito aos módulos operacionais. Migrações são versionadas, revisadas e testadas em PostgreSQL descartável; não alterar migração aplicada nem sincronizar destrutivamente em produção. Separar credenciais de migração e aplicação.

Alteração de negócio e auditoria correspondente devem ser gravadas na mesma transação. Usar bloqueios, atualizações condicionais, restrições e ordem consistente de acesso para evitar saldos negativos, duplicidades e perda de atualização. Repetições de comandos críticos devem ser idempotentes; reutilização de identificador com conteúdo incompatível será rejeitada. Erros concorrentes recuperáveis poderão ser repetidos de forma limitada quando seguro.

Transações obrigatórias incluem: empresa + primeira filial; proteção da última filial ativa; transferência de operacional + revogação; estoque e movimentos; envio/recebimento de transferência; reserva/conclusão/cancelamento de venda; pagamento e caixa; peças de OS; mudanças comerciais e auditoria.

Processos automáticos, como expiração de reservas e fechamento de ciclos, precisam de escopo técnico restrito, execução recuperável e proteção contra concorrência. A expiração é verificada também na transação de conclusão da venda, mesmo se o processo periódico atrasar.

Para vendas, uma transação autorizada deve abranger versão e chave idempotente, reserva/estoque, unidade e local, caixa, snapshots e `auditoria.append`. A operação que identifica prazo vencido não pode consumir reserva nem registrar pagamento; a liberação precisa confirmar em transação própria recuperável, pois rollback da conclusão não persiste expiração. Conclusão, expiração e cancelamento disputam a mesma reserva; conclusão, devolução, estorno, inspeção e fechamento disputam os recursos compartilhados correspondentes. Ordenar os bloqueios de forma global, compatível com estoque, locais, unidades, OS e caixa, antes da implementação. A chave idempotente de um comando composto governa todos os seus movimentos; repetição autorizada recupera o resultado original sem efeitos parciais.

### 7.1. LOGIN-RL-01 — fronteira pré-autenticação e concorrência

**Persistência dedicada.** PostgreSQL 18 compartilhado, Prisma e migration incremental futura; não criar schema/SQL/migration nesta atividade. Modelar contadores próprios de login, com unicidade por dimensão/identificador HMAC, início e expiração explícitos, contagem limitada e metadados mínimos para reset concorrente. Índice de expiração e constraints devem sustentar admissão e expurgo sem varredura global no caminho crítico. Não reutilizar `ConviteLimite` como tabela genérica: sua função fixa cinco tentativas/minuto, retorna booleano, elimina expirados no caminho de admissão e não representa as janelas, recibos ou reset do login. SMTP usa eventos imutáveis/janela móvel e também não é motor adequado. Reaproveitar padrões restritos de persistência e testes, sem acoplamento entre módulos.

**Capacidade restrita.** Autenticação antecede sessão/tenant. Adotar fronteira pré-autenticação específica, com funções SQL fixas de admissão, conclusão/reset e expurgo, seguindo o padrão existente de funções `SECURITY DEFINER`: proprietário controlado de migração sem BYPASSRLS, `search_path` fixo, objetos qualificados, parâmetros limitados/validados, sem SQL dinâmico, `EXECUTE` revogado de PUBLIC e concedido somente nas funções necessárias ao runtime. Tabelas próprias com ENABLE/FORCE RLS, policies explícitas e nenhum SELECT/DML direto do runtime; conferir owner/grants efetivos no teste real. Não inventar empresa, usuário autenticado ou sessão técnica. Na infraestrutura, `GlobalTransactionExecutor` pode transportar a chamada parametrizada dessa capacidade, como no auth vigente, mas não concede permissão adicional e não autoriza leitura/escrita global genérica nem bypass. `PrismaService` permanece privado. Preservar integralmente `AuthorizedTenantTransactionExecutor`, executores tenant e RLS operacional; não reutilizar executor interno de fundação ou operacional fora de seu escopo.

**Admissão atômica.** Depois da proteção HTTP/validação estrutural e resolução confiável de origem, o serviço de login deve exigir a admissão antes de `AuthRepository.credencial` e `verificarSenha`. Não concentrar a regra no controller nem depender de bloqueio frontend. Em transação curta, serializar as três chaves em ordem determinística global por dimensão e identificador, inclusive quando ainda não houver linha. Avaliar UPSERT condicional combinado com locks de linha ou advisory locks transacionais para chaves ausentes; UPSERTs independentes sem transação conjunta não bastam. Sob os locks, usar amostra do relógio PostgreSQL após a espera, revalidar janelas e só consumir todas se todas admitirem. Rejeição não incrementa nenhuma dimensão nem prolonga janela; obter o maior tempo restante entre as esgotadas para o 429. Expiração lógica ocorre quando relógio atinge a expiração, sem depender da remoção da linha. O resultado de admissão só vale após commit; qualquer falha de verificação/gravação/commit impede lookup/scrypt e retorna 503. Não manter transação, conexão reservada ou lock durante scrypt.

**Invariante obrigatória de reset seletivo.** Cada admissão bem-sucedida de persistência fornece ao backend um recibo interno de sua posição serializada e geração de janela por dimensão, sem expô-lo ao navegador. Se A foi admitida antes de B e A autentica com sucesso depois da admissão de B, o reset da conta/par de A pode retirar somente admissões até A, preservando B. Sucessos fora de ordem não retrocedem um reset já aplicado; sucesso de janela antiga não apaga nova geração, inclusive após expurgo/recriação (evitar ABA). IP nunca é resetado. Não basta `DELETE`, atribuir zero ou subtrair a contagem lida antes de scrypt.

Uma estratégia tecnicamente viável a revisar na #71 é manter geração não reutilizável, sequência monotônica de admissões e marcador monotônico de reset por chave; o saldo corresponde às admissões da geração posteriores ao marcador. Só avançar o marcador até a posição do sucesso naquela geração. Se houver saldo posterior, conservar sua janela; se não houver, a próxima primeira admissão abre nova janela. Recibo antigo não pode atingir linha recriada. Não é schema aprovado nem implementação comprovada: desenhar emissão/validação do recibo e provar com PostgreSQL real. Recomenda-se concluir reset e criação efetiva de sessão na mesma transação curta, preservando revisão de credencial, índice de sessão única, auditoria e ordem compatível de locks; admissão anterior permanece em transação separada. Finalização não pode permitir reset público arbitrário. Revalidar essas fronteiras na #71, sem alterar o algoritmo scrypt ou a política de sessões.

## 8. Garantias arquiteturais dos domínios

| Domínio | Garantia obrigatória |
|---|---|
| Empresas/filiais | Primeira filial criada atomicamente; última ativa protegida; autorização por empresa e filial. |
| White-label | Configuração por empresa; somente Super Admin edita/publica; rascunho e publicação atômica; aplicação às interfaces previstas no Documento 02. |
| Catálogo | Categorias por empresa; produtos e preços independentes por filial; regras de exclusão e unidades físicas preservadas. |
| Estoque/transferências | Disponível, reservado e trânsito distintos; estoque não negativo; transferência apenas na mesma empresa; recebimento integral, sem duplicidade; recusa exige retorno físico ou redirecionamento permitido. |
| Vendas/caixa | VND-01–VND-09 do Documento 02: reserva por local/unidade, expiração recuperável, conclusão e pagamentos atômicos, aprovação vinculada à fotografia, cancelamento/devolução/estorno rastreáveis e inspeção antes de repor. |
| OS | Custódia separada de estoque próprio; autorização explícita e vinculada à versão antes da execução; mudanças materiais exigem nova autorização; técnico atribuído; peças baixadas somente no uso; pagamentos associados aos caixas abertos correspondentes. |
| Auditoria | Alterações persistidas auditadas atomicamente; correção por novo evento; segregação comercial e proteção de segredos. |
| Assinaturas | Planos e condições versionados; valores decimais exatos; usuários registrados inclusive bloqueados/desativados no fechamento; valores contratados, não recebidos; sem cobrança SaaS. |

A máquina de estados de OS está especificada na S04-01; a de vendas está especificada no adendo VND-01–VND-09 do Documento 02 v1.5 (P-04 resolvida documentalmente). A correspondência/deduplicação de produtos em transferências continua dependente de P-03. A matriz de campos cadastrais de Empresa e Filial está formalizada no Documento 02, seção 4.1. Não considerar aprovadas as tabelas propostas na versão 1.1 sem deliberação específica.

### 8.1. DC-01 — IMEI e unidade física: aprovada e complementada em 23/10/2026

Cada unidade física tem ID interno globalmente único e pode possuir vários identificadores IMEI. Cada IMEI normalizado, quando informado, será único globalmente e não poderá pertencer a duas unidades distintas. IMEI permanece opcional quando aplicável. Transferências preservam identidade e histórico da unidade. A modelagem deverá separar unidade e identificadores, validar normalização e impedir duplicidade por restrição de banco antes do estoque de aparelhos. A decisão de unicidade está aprovada; detalhes de schema e testes são execução técnica.

A complementação aprovada pela equipe em 23/10/2026 para a Issue #53 define as seguintes convenções:

- a unidade física usa UUID interno globalmente único e estável e admite zero, um ou vários IMEIs;
- IMEI é armazenado como string de exatamente 15 dígitos ASCII (`0` a `9`), preservando zeros iniciais;
- a aplicação normaliza com `trim()` somente nos espaços externos e valida o dígito verificador por Luhn; separadores internos, preenchimento de zeros e correção de dígitos não integram a normalização;
- a ausência é representada no contrato HTTP pela omissão do campo ou por `[]`; `null` explícito é rejeitado;
- o PostgreSQL aceita a representação canônica, reforça formato e Luhn e impõe unicidade global do IMEI normalizado, inclusive entre tenants e sob concorrência;
- colisões retornam erro neutro, sem revelar o tenant, a unidade ou o IMEI já persistido;
- o isolamento por RLS, os vínculos de empresa, filial e produto e a auditoria usam a mesma transação e conexão da escrita;
- integrações futuras de transferência preservam o UUID, os IMEIs e o histórico da unidade.

Luhn verifica somente a consistência do dígito verificador; não comprova autenticidade, propriedade ou situação do aparelho. Esta complementação resolve a P-08 no alcance acima e não antecipa estados, saldos, movimentações ou transferências.

### 8.2. DC-03 — valores e vencimentos: aprovada

Valores monetários usam decimal exato, sem ponto flutuante binário. A convenção aprovada é arredondamento decimal `HALF_UP` para duas casas nos pontos definidos pelo cálculo. Se o dia contratado de vencimento não existir no mês, usar o último dia do mês sem alterar permanentemente o dia de referência. **DC-02 permanece aberta:** a fórmula do primeiro ciclo proporcional, inclusão de datas, ordem de descontos e momento do arredondamento dependem de definição comercial antes de implementar esse cálculo. Não presumir fórmula por dias corridos como aprovada.

### 8.3. DC-10 — locais físicos e reconciliação (#62/#55)

Revisão de 23/10/2026 baseada nas decisões aceitas pela equipe na #62 e nas respostas de Pedro para reconciliação da #55. A fonte funcional é o Documento 02, adendos LF-01 e RC-01; o [ADR 0002](../adr/0002-locais-fisicos-e-saldos-por-local.md) registra a escolha de saldo por local em vez de mera indicação de localização. Estas garantias orientam implementação futura, sem afirmar que schema, migrações, contratos ou integrações já foram alterados.

#### Identidade, persistência e consultas

- Local tem identidade estável e vínculo imutável com empresa/filial; código canônico único na filial, inclusive para inativos, e imutável; somente descrição pode ser editada conforme LF-01, além das transições explícitas de ativação. Não criar hierarquia nem exclusão física.
- Integridade referencial deve impedir que saldo, movimento ou unidade referenciem produto/local de outra empresa ou filial. Restrições de unicidade e não negatividade devem reforçar validações do backend no PostgreSQL; revisar índices dos vínculos e das consultas por empresa/filial/produto/local. O schema concreto e as migrações serão revisados na implementação, sem substituir Prisma/PostgreSQL/RLS.
- Para estoque próprio na loja, a soma dos saldos por local deve coincidir com o saldo agregado da filial/produto; se ambos forem persistidos, atualizá-los atomicamente. Não adicionar estoque em terceiros ou custódia a essa soma nem usar local como classificação.
- Unidade integrante do estoque próprio na loja tem exatamente um local atual; unidade registrada como não integrante desse estoque não recebe localização atual fictícia. Distinguir associação atual de referências históricas, preservando UUID, IMEIs e vínculos anteriores. O registro dessa participação não define estados comerciais de venda, OS ou trânsito.
- Movimentos usam referências estáveis para locais; consultas resolvem a descrição atual, inclusive de locais inativos. Auditoria de edição preserva os valores anteriores/novos, sem reescrever movimentos. Movimentos legados sem local permanecem sem referência e são apresentados como “Local não registrado”.
- Local físico de origem/destino não substitui os campos textuais já existentes nos contratos do motor. Os contratos da #62 devem distinguir essas informações e ser compartilhados com #55/#57.

#### Transações e concorrência

- Coordenar #62/#55 com os participantes transacionais já existentes do estoque e das unidades; receber a mesma transação/conexão autorizada, sem confirmações parciais ou transações independentes para unidades, saldos e auditoria.
- Movimentação entre locais debita origem e credita destino na mesma operação lógica, preservando total, classificação e custo. Quando houver unidades, validar explicitamente sua identidade, quantidade e localização; não selecionar unidades por ordem de cadastro.
- Expandir a ordem de bloqueios do motor de forma única para todos os comandos que disputem produto, locais, saldos e unidades. Preservar a precedência da chave idempotente e produto já usada pelo motor; ordenar recursos adicionais por identidade estável, inclusive em movimentos de sentidos opostos. A implementação deve demonstrar essa ordem e validar compatibilidade com os fluxos de inativação e reconciliação.
- Inativação e novos movimentos precisam disputar a validação de estado/saldo de modo serializado: nunca confirmar saldo em local inativado nem inativar local com saldo. A validação somente na leitura inicial ou na interface não atende a garantia.
- Chave de idempotência governa a operação composta, incluindo locais, unidades, correção e reconciliação. Incorporar os dados relevantes ao conteúdo normalizado; retorno de repetição reutiliza o resultado original sem novos movimentos, unidades, ajustes ou auditorias. Conteúdo incompatível para a mesma chave é rejeitado.
- Conferência física ocorre fora de transação longa com bloqueios. Na confirmação, revalidar o estado que fundamentou a conferência sob controle de concorrência: mudança relevante exige revisão pelo administrador, sem sobrescrever silenciosamente operações posteriores. O mecanismo concreto de versão/comparação deve ser documentado no contrato da #55 e testado.

#### Implantação e reconciliação

- Complementação de 23/10/2026 confirmada por Pedro: persistir modo explícito e imutável de controle por produto (`QUANTIDADE`/`UNIDADES`), reforçado por CHECK e proteção de edição no PostgreSQL. Na migração, classificar como `UNIDADES` quando já houver unidade cadastrada e como `QUANTIDADE` nos demais casos, com auditoria técnica. Exigir escolha no cadastro HTTP; manter produtos `UNIDADES` impedidos de usar comandos somente por quantidade até a composição da #55, sem tratar a classificação inicial como reconciliação. Impedir cadastro de unidades pela API para produtos `QUANTIDADE`.

- Migração versionada cria o local protegido “Não alocado” por filial e aloca somente quantidades existentes de estoque próprio na loja. A retomada não pode duplicar alocação; preservar totais e auditar a origem técnica real da mudança, sem atribuir a um usuário fictício ou gerar entrada de estoque.
- Não deduzir associação de unidades a estoque/local com base em igualdade de contagem ou ordem de cadastro. Divergências impedem comandos ordinários do produto individualizado, mas não consultas ou o comando específico de reconciliação autorizado.
- RC-01 exige confirmação do administrador na filial ativa selecionada, contagem física por local e identificação explícita de unidades encontradas/não encontradas. Novas unidades identificadas seguem DC-01 e não constituem, por si, entrada de estoque. Unidade não encontrada preserva identidade/IMEIs/histórico e passa a não integrar o estoque atual, sem local inventado ou reclassificação automática para terceiros.
- Confirmação calcula somente a diferença de saldo entre o estado anterior validado e a contagem física; compõe ajustes justificados, realocações rastreáveis, cadastros/vínculos explícitos e auditoria na mesma transação. Se não houver diferença, não criar entrada ou ajuste fictício; ainda auditar a reconciliação e suas alterações reais. Contagem final zero não exige movimento de quantidade zero.
- Liberar o produto apenas quando o resultado confirmado satisfizer a correspondência entre saldo e unidades por local e no total. Falha, conflito de identidade ou conferência desatualizada reverte tudo; não liberar parcialmente nem remover restrições por mera alteração de uma marca de bloqueio.

#### Segurança e contrato de verificação

- RLS com contexto na mesma transação/conexão e runtime sem bypass abrange locais, saldos, vínculos atuais, movimentos e registros de reconciliação que forem persistidos. Reforçar autorização por perfil e filial, inclusive em contagens e filtros; reconciliação não cria acesso privilegiado geral.
- Auditoria registra alterações efetivas de cadastro/estado, alocação inicial, movimentação/correção e reconciliação; inclui ator real, data/hora, escopo, justificativa quando exigida, antes/depois e UUIDs envolvidos, sem IMEIs completos, tokens ou credenciais.
- A #55 documenta os campos semânticos da conferência/confirmação: produto, contagens por local, unidades encontradas e não encontradas, unidades explicitamente novas, justificativa, base de concorrência e chave idempotente. Resposta identifica resultado, diferenças, movimentos vinculados e repetição, sem apresentar persistência parcial como sucesso. Não fixar rotas ou versionamento novos sem revisar os contratos adotados na implementação.
- Prova mínima em PostgreSQL real com credencial runtime: todos os LF-01-CA01–CA10 e RC-01-CA01–CA06, incluindo rollback de auditoria, isolamento entre tenants/filiais, divergência de localização mesmo com totais iguais, inativação concorrente, movimentos em sentidos opostos, confirmação desatualizada e repetição da composição completa.

Responsabilidades: #62 entrega cadastro/interface de locais, saldos por local, movimentos entre locais/correções, contratos e migração; #55 integra unidades e executa RC-01; #57 adapta os formulários e consultas gerais de estoque. A conclusão integrada depende das três, sem alterar responsáveis ou antecipar transferências entre filiais.

### 8.4. DC-05 — fronteira técnica de vendas e caixa (MVP-02)

**Fonte funcional:** adendo VND-01–VND-09 do Domínio 08 do Documento 02 v1.5. O núcleo usa produtos genéricos com controle `QUANTIDADE` ou `UNIDADES`, IMEI opcional e identidade física por UUID, sem dependência do módulo de OS. Preservar NestJS/Fastify, Prisma, PostgreSQL 18 compartilhado, RLS, sessões opacas e os módulos existentes. Vendas coordena o caso de uso; estoque, locais, unidades físicas, caixa e auditoria participam pela mesma `TransactionClient` autorizada, sem transações aninhadas, lançamentos avulsos ou duplicação dos motores.

**Reserva e disponibilidade.** `SaldoEstoque.quantidadeDisponivel` representa o agregado livre e `quantidadeReservada` o agregado comprometido. `SaldoLocal.quantidade` representa quantidade física e não deve diminuir ao reservar. Para `PROPRIO_LOJA`, disponibilidade local é físico menos reservas ativas daquele local; soma dos físicos locais é disponível agregado mais reservado agregado. Reserva de `q` transfere `q` de disponível para reservado sem movimento físico; consumo reduz reservado e físico uma vez; liberação/expiração devolve `q` ao disponível sem alterar físico. Reposição apta aumenta físico e disponível. Preservar trânsito e terceiros separados. Persistir reserva com venda/item/produto/empresa/filial/local/unidades e prazo, impor unicidade ativa da unidade física e bloquear o saldo local concorrente. Saídas manuais, ajustes, movimentos entre locais, transferências, reconciliação, exclusão e consumo de peça pela OS devem verificar a disponibilidade real e a identidade das unidades; o saldo físico isolado não autoriza consumir o reservado. Inativação de local continua proibida com saldo físico. Compatibilizar projeções de `/estoque/saldos` e `/locais/saldos` para apresentar físico, reservado e disponível reais, sem quebrar a semântica histórica de `SaldoLocal.quantidade`. Essas adaptações exigem implementação futura.

**Expiração automática restrita.** O backend executa varredura a cada 60 segundos e recupera trabalho atrasado sem sessão humana. A implementação futura precisa de descoberta mínima de pendências por fonte confiável e capacidade técnica separada, com credenciais restritas, contexto de empresa e filial estabelecido e revalidado na mesma transação/conexão de cada mutação, RLS `ENABLE`/`FORCE`, grants mínimos e auditoria `SISTEMA` atômica. Não usar `InternalTenantTransactionExecutor` além da criação inicial nem `GlobalTransactionExecutor` como bypass. A infraestrutura atual revalida usuário de sessão; portanto não fornece, por si, uma escrita automática autorizada. A adaptação específica da capacidade técnica, suas policies e sua prova de isolamento pertencem à #84. Empresas bloqueadas e filiais inativas congelam a liberação sem prorrogar o prazo; após reativação, o atraso é processado e a conclusão vencida permanece proibida. Duas instâncias/reinício não podem duplicar liberação ou auditoria.

**Caixa e pagamentos.** A extensão futura do ledger aceita `PAGAMENTO_VENDA` e `ESTORNO_VENDA` sem alterar `FUNDO`, `SANGRIA` e `PAGAMENTO_OS`. Cada pagamento vincula venda, caixa original, meio e movimento; cada estorno referencia pagamento e cancelamento/devolução, usa caixa aberto da mesma filial selecionado pelo administrador e preserva fechamento anterior imutável. FKs compostas, checks, triggers, RLS, projeções e apuração precisam impedir vínculos cruzados entre venda/OS e duplicação. `CaixaMovimento.valor` segue positivo, com sinal pelo tipo. Dinheiro líquido incorpora pagamentos de venda e estornos e exige saldo físico suficiente; estorno eletrônico pode tornar o esperado daquele meio negativo. A constraint atual de esperado não negativo e o cálculo atual de fechamento precisam de migração incremental e revisão, sem reescrever migrations aplicadas. A unicidade atual de `(empresa_id, chave_idempotencia)` em `CaixaMovimento` permite só um movimento por chave: comandos de venda com pagamentos/estornos múltiplos exigem desenho de comando e chaves filhas rastreáveis e idempotentes, preservando a OS. Bloquear caixa e venda/reserva em ordem comum para serializar conclusão com fechamento. Nenhum endpoint de pagamento de venda avulso no caixa.

**Valores, histórico e autorização.** Aplicar decimal exato e `HALF_UP` (DC-03), respeitando `NUMERIC(11,2)` vigente para preços/movimentos e `NUMERIC(30,2)` para esperados/diferenças. Ratear por subtotal, ordem estável de criação/ID e UUID canônico de unidade; distribuir resíduos sem exceder limites, conservando centavos em devoluções sucessivas. Capturar preço de venda ao reservar e custo cadastral opcional na conclusão; snapshots e pagamentos originais são imutáveis. Não calcular lucro, margem, comissão ou custeio contábil. Custo é leitura exclusiva do Administrador. Autenticação, perfil, escopo, versão, política, caixa aberto e reservas são revalidados na transação. `AuthorizedTenantTransactionExecutor` é usado nas operações humanas; `Todas as filiais` permite apenas consulta administrativa, nunca escrita. Super Admin não acessa vendas nem agregados. Dados de cliente, IMEIs, credenciais e chaves não entram em logs ou auditoria em forma sensível; cada mutação audita ator, escopo e efeitos na mesma transação, e falha de auditoria reverte tudo.

**Contratos e incompatibilidades da implementação atual.** O Documento 02 define métodos, rotas, campos, estados, respostas e permissões; erros seguem `{ statusCode, code, message, requestId }` e categorias `VALIDATION`/400, `AUTHENTICATION`/401, `AUTHORIZATION`/403, `NOT_FOUND`/404, `CONFLICT`/409 e `INTERNAL`/500. Repetição idêntica revalida acesso e recupera a resposta original; versão avançada pelo próprio comando não invalida replay. A #84 deve adaptar os contratos existentes de produtos, unidades, saldos e caixa, inclusive filtros e disponibilidade por local, sem duplicar endpoints. O schema atual não contém venda, reserva, cliente de vendas ou vínculo de estorno; sua criação e as alterações de policies/grants são implementação futura, sujeitas a revisão de modelagem e migração versionada. A #89 consome os contratos reais após essa integração; esta revisão não os declara disponíveis.

## 9. Auditoria e segregação de dados

Eventos de auditoria incluem identificador, ator, data/hora, ação, entidade, resultado, contexto de empresa/filial quando aplicável e alterações relevantes com redação de segredos. Eventos não serão editáveis pelas APIs de negócio; correções geram novos eventos. Eventos de tentativas rejeitadas que não produzam alteração podem usar fluxo de segurança separado, sem registrar credenciais e sem alegar que foram persistidos em transação revertida.

**Eventos comerciais de assinaturas são exclusivos do Super Admin**: não aparecem para administradores ou operacionais em listagens, detalhes, filtros, buscas, contagens, agregações ou APIs. A restrição é aplicada no servidor antes de paginação e contagem. Super Admin acessa somente auditoria administrativa/comercial permitida, não a auditoria operacional de tenants. Não há exportação de auditoria no MVP.

**DC-08/P-01 — AUD-01–06 (MVP-10).** A decisão funcional aprovada por Matheus
Pereira da Silva em 11/12/2026 estabelece 5 anos para auditoria de negócio
(inclusive administração e comercial SaaS), 12 meses para segurança/autenticação
e 30 dias para logs técnicos. Classificar separadamente registros com obrigações
legais próprias; anexos de OS dependem de deliberação específica. A validação
jurídica e de privacidade permanece pendente e bloqueia produção, sem impedir
adequações técnicas locais. Não implementar expurgo automático de auditoria;
preparar procedimento autorizado de eliminação/anonimização antes dos vencimentos,
com backups e exceções legais. O expurgo técnico de contadores/telemetria agregada
do rate limiter mantém sua especificação independente.

**Gravação e projeções.** Selecionar campos por caso de uso, preferindo IDs internos
e indicadores de alteração em lugar de dados pessoais completos. Nunca registrar
IMEI completo, segredos, credenciais, hashes de credenciais ou dados sensíveis de
pagamento. Tratar textos livres e aplicar proteção também em projeções de leitura,
inclusive de eventos legados, sem sobrescrevê-los. O redator TypeScript é defesa
adicional; revisar igualmente os produtores SQL que não o utilizam. Regex/denylist
não garantem detecção absoluta. Preservar contratos cadastrais e documentos
operacionais legitimamente necessários; custos de produtos/estoque e CSV não
recebem restrição global nesta entrega.

**Históricos autorizados.** OPERACIONAL pode ler históricos de operações de outros
colaboradores da própria filial, conforme AUD-04, sem dados pessoais completos,
JSON bruto, snapshot de custo de vendas ou histórico administrativo do caixa.
Identificar os responsáveis de OS com os IDs já persistidos. A autorização de
consulta não permite executar operações. SUPER_ADMIN não lê operações tenant;
ADMINISTRADOR não lê auditoria comercial SaaS. Segregar antes de filtros,
contagens, buscas e paginação; #99/#100 ficam adiadas.

**Persistência e provas.** Preservar RLS ENABLE + FORCE, sessões opacas,
AuthorizedTenantTransactionExecutor e auditoria na mesma transação/conexão da
mutação. korus_runtime continua sem UPDATE/DELETE/TRUNCATE/SELECT genérico em
eventos_auditoria; correções são novos eventos relacionados. SQL alterado exige
migration incremental, preservando funções de contexto, grants e atomicidade.
Nenhum registro histórico é alterado destrutivamente. O
[relatório MVP-10](../testes/mvp-10-auditoria-privacidade.md) distingue decisões,
implementação, testes efetivamente executados e limitações.

**Privacidade e produção.** A contratante controla os tratamentos de dados de seus
clientes; Korus atua como operador e como controlador dos próprios tratamentos
administrativos/comerciais, conforme atividades efetivas. Restringir, justificar
e rastrear acesso técnico; usar dados sintéticos em desenvolvimento e tratar
solicitações de titulares por procedimento administrativo, sem novo módulo.
Bases legais, contratos, política de privacidade e validação jurídica são
condicionantes abertas de produção. Encaminhar retenção temporal dos logs à
infraestrutura na topologia real: rotação Docker por tamanho/quantidade não
comprova 30 dias. Vendas/PDV (#84/#89) devem comprovar AUD-02/03/04/06 antes do aceite,
sem implementação antecipada nesta issue.

## 10. APIs, arquivos e integrações

API HTTP NestJS sobre Fastify, com contratos documentados, DTOs validados, erros padronizados, paginação após autorização e identificação de requisições. Cookies, proteção CSRF, CORS, limites de requisição, uploads e plugins deverão ser configurados com soluções compatíveis com o adaptador Fastify. Contratos tipados/OpenAPI são recomendação técnica, não nova funcionalidade. Chaves de idempotência ou identidades persistidas protegem comandos críticos.

Armazenamento de imagens, logos e anexos deve validar conteúdo, tipo e tamanho. Arquivos privados de OS exigem autorização própria: RLS protege linhas, não objetos em armazenamento externo. Para anexos privados de OS, aplica-se a decisão DC-11 abaixo. A seleção dos demais usos de mídia segue sua deliberação própria. E-mail atende convites e recuperação; intenções de envio associadas a transações deverão ser recuperáveis, sem declarar envio bem-sucedido antes da confirmação do provedor.

### 10.1. LOGIN-RL-01 — extensão HTTP e BFF na MVP-03B

Manter `{ statusCode, code, message, requestId }`. O serializador atual preserva status 429/503 de `HttpException`, mas classifica-os como `VALIDATION`/`INTERNAL`, usa mensagens fixas genéricas e não emite `Retry-After`; a #71 deve introduzir tratamento semântico restrito para o limitador, mantendo o envelope e sem serializar corpos arbitrários de exceções. Os nomes de códigos públicos adicionais, se necessários, devem ser formalizados na revisão de contrato da #71; não há novos códigos implementados nesta revisão. Não afirmar que o texto interno de `UnauthorizedException` chega ao cliente: o filtro o substitui.

429 usa a mensagem exata de LOGIN-RL-01-R06, `Retry-After = ceil(maior prazo restante das restrições esgotadas em segundos)` e `Cache-Control: no-store`. Persistência indisponível usa 503, `Retry-After: 30` e resposta segura não cacheável, sem autenticar. Não revelar a dimensão bloqueadora, existência de conta ou valores dos contadores. O prazo representa a fotografia da resposta; admissões posteriores podem mudar a disponibilidade.

`login-relay.ts` atualmente converte qualquer falha diferente de 400/401 em 503 e projeta apenas `{ code }`. Adaptar na #71 o relay, route handler, serviço cliente e formulário para preservar o contrato autorizado, 429/503 e cabeçalhos pertinentes, distinguindo falha de transporte do BFF de indisponibilidade sinalizada pelo limitador. Construir respostas com campos/cabeçalhos explicitamente permitidos; não repassar segredos ou `Set-Cookie` em erro. Sem retentativas automáticas. Exibir tempo restante quando disponível no próprio formulário, sem toast. Preservar validação de Origin, cookie HttpOnly e fluxo de sucesso vigente. Não atribuir `Retry-After: 30` automaticamente a todo erro de rede não classificado como falha do limitador.

**Esclarecimento aprovado na correção da MVP-03B (#71), 11/12/2026:** 429 preserva o prazo válido do backend; indisponibilidade classificada do limitador e origem confiável indisponível usam 503 com 30 segundos. Um 503 legítimo do ingresso preserva seu prazo válido autorizado, sem substituí-lo por 30. Falhas genéricas de transporte/timeout e respostas inválidas do upstream usam 503 sem inventar `Retry-After`. Permanecem envelope neutro, `no-store` e ausência de retry automático. No contrato atual, o backend classifica suas indisponibilidades com `Retry-After: 30`; o relay preserva esse cabeçalho validado e só estabelece localmente 30 quando não consegue determinar a origem confiável. A comprovação do ingresso real continua pendente.

## 11. Ambientes, operação e observabilidade

Complemento da Issue #61, solicitado pelo responsável em 25/10/2026: a configuração
SMTP global (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`,
`SMTP_FROM`) é editável por qualquer Super Admin autorizado no painel e persiste
criptografada com AES-256-GCM em PostgreSQL, sob RLS e funções restritas. A chave
permanece no ambiente privado do backend, separada do banco e do repositório.
Auditoria e atualização compartilham transação, sem valores SMTP nos eventos.
Alterações valem nos próximos envios sem reinício; o processador é iniciado com
a API e acionado após cada solicitação confirmada. Cadastro e solicitação de convite
permanecem distintos. Contratos, transição, destinos, rotação e recuperação:
[Configuração SMTP](../../backend/src/email/CONFIGURACAO-SMTP.md).

Complemento aprovado pelo responsável em 27/10/2026 na revisão da Issue #61:
teste de envio usa snapshot da configuração persistida e versão confirmada pelo
Super Admin. Reserva auditada e limites de uma tentativa/minuto por ator e dez/hora
globais são atômicos, sob lock transacional no PostgreSQL, usando somente eventos
imutáveis e índices específicos. O SMTP ocorre fora da transação; sua conclusão
gera outro evento, sem dados SMTP ou destinatário. Nenhum envio ocorre se a reserva
falhar. Uma interrupção após aceite externo pode deixar resultado indeterminado;
não há reenvio automático do teste. Transporte de convites e testes compartilha
validação DNS/SSRF, TLS e prazos; dependências são injetadas, e a fábrica de entregas
compõe o snapshot atualizado por mensagem.

Desenvolvimento reproduzível com Docker Compose, backend NestJS/Fastify e PostgreSQL 18; separar desenvolvimento, testes e produção, credenciais e dados. Produção exige HTTPS, segredos fora do repositório, persistência, backups e restauração testada. Hospedagem e armazenamento serão definidos segundo recursos disponíveis; não exigir Kubernetes.

Logs técnicos estruturados devem conter correlação de requisição, operação e resultado, sem senhas/tokens ou dados pessoais desnecessários. Monitorar disponibilidade, erros, latência, banco, processos periódicos e envios de e-mail. Métricas de infraestrutura não criam novos indicadores comerciais do Super Admin.

### 11.1. LOGIN-RL-01 — operação, retenção e evidências

Aplicar os prazos aprovados de LOGIN-RL-01-R09: contadores expirados por 24 horas após expiração, expurgo a cada 1 hora e telemetria técnica inicial de 30 dias, armazenamento principal PostgreSQL. A expiração de janela independe do job. Expurgo em lotes controlados, por índice, com coordenação entre instâncias e retomada após indisponibilidade; revalidar elegibilidade sob lock para não apagar linha renovada/resetada. Se o processo atrasar, recuperar o atraso sem multiplicar trabalho nem prometer remoção pontual durante uma queda. Tamanho do lote e orçamento de execução são detalhamento técnico da #71, sujeitos à medição.

Há processadores Nest com ciclo de vida, temporizadores, prevenção de sobreposição local e reservas SQL (`ProcessarConvitesService`, `ProcessarRecuperacoesService`, entregas Minha Conta e reconciliador de anexos). São padrões reaproveitáveis, não um scheduler durável genérico nem expurgo de login já existente. Criar capacidade de limpeza restrita do próprio login, sem excluir auditoria administrativa, convites, evidências de OS ou registros operacionais.

Medir agregadamente tentativas de login, sucessos, falhas de autenticação, 429, 503, falhas de comunicação confiável, latência do limitador, falhas de expurgo e crescimento da tabela. Evitar labels por HMAC, conta, IP, usuário ou requestId; correlação técnica em log mínimo não é label de métrica. Não registrar payloads, senhas, tokens, e-mails/IPs em texto puro ou cabeçalhos secretos. Conferir redaction e retenção no Nginx, Fastify/Nest, BFF e provedor; logs externos não foram verificados. O filtro Nest inspecionado registra metadados permitidos de falha interna; não há telemetria completa de login. Não copiar eventos imutáveis de auditoria para implementar contadores descartáveis. Estes prazos técnicos não encerram P-01/DC-08 nem validam juridicamente a auditoria definitiva.

Rotacionar HMAC altera todas as chaves: troca imediata equivale a perder cotas ativas; instâncias com segredos distintos fragmentam o limite e a paridade BFF/API. Hashes antigos não podem ser recalculados sem os identificadores originais, que não devem ser persistidos. Recomenda-se plano coordenado e versionado que preserve restrições anteriores durante a transição, com segredos privados e prova de concorrência; mecanismo e eventual reset emergencial exigem deliberação antes da rotação. Rotação de `BFF_PROXY_SECRET` é independente e precisa evitar aceitação indefinida do segredo anterior. Não foi aprovada perda silenciosa de contadores.

Antes de implementar a identificação de origem, obter evidência sanitizada do projeto/runtime Vercel, cabeçalhos efetivos e regra de sobrescrita, domínios/rotas, eventual proxy/Trusted Proxy e um teste controlado de spoofing. Antes de homologar, conferir Nginx efetivo (includes, `proxy_set_header`, realip, logging e TLS), firewall/security groups, publicação de portas/rede Docker, IP de socket visto pelo Fastify e lista de proxies autorizados; comparar API direta e BFF em IPv4/IPv6. Conferir transporte HTTPS e segredo privado sem revelar seu valor. Nenhuma configuração real de produção foi acessada nesta atividade. Sem essas provas, não declarar topologia confiável ou liberação para produção.

Riscos residuais: cota por conta permite negação temporária por terceiros; NAT compartilha cota de IP; rotação de endereços IPv6 contorna dimensão por endereço; IPs e contas diferentes admitem carga agregada e cardinalidade sem teto global aprovado. Retenção/expurgo limitam duração, não volume instantâneo. Avaliar prefixo IPv6 e proteção global de capacidade/crescimento em issue própria, com parâmetros submetidos ao responsável; não introduzir novos limites no Nginx ou aplicação nesta revisão.

## 12. Verificações de qualidade

Testes unitários para regras, integração com PostgreSQL descartável e migrações reais, contratos HTTP executados sobre NestJS/Fastify, fluxos críticos, isolamento e concorrência. Validar cookies, CSRF, CORS, limites e uploads no adaptador HTTP escolhido. Mocks do frontend não comprovam integração concluída.

**Mínimo verificável:**

1. Tenant A não lê ou modifica tenant B; consulta sem contexto RLS falha; runtime não contorna políticas.
2. Super Admin não obtém dados operacionais nem filiais individuais; auditoria comercial não vaza por contagem ou filtro.
3. Logins concorrentes preservam uma sessão; revogações e inatividade funcionam no backend.
4. Empresa nasce com primeira filial; inativações concorrentes preservam uma filial ativa.
5. IMEI globalmente único entre unidades, com múltiplos IMEIs permitidos na mesma unidade.
6. Saídas concorrentes não geram estoque negativo; transferências e recebimentos repetidos não duplicam saldos; exceção de filial inativa é estritamente limitada.
7. Reserva expirada não conclui; conclusão, cancelamento e devolução não duplicam efeitos.
   Para a #84, demonstrar também os cenários da seção 13 do adendo VND do Documento 02: reserva concorrente por local/unidade, bloqueio de saídas e peças da OS sobre reservado, expiração após atraso/reinício/inativação, corrida com fechamento, pagamento misto/troco, estorno em outro caixa, esperado eletrônico negativo, inspeção posterior, rateio e rollback conjunto sob RLS e credenciais restritas.
8. OS não executa sem autorização da versão vigente; peças e pagamentos não são duplicados.
9. Alteração e evento de auditoria persistem juntos; segredos são excluídos.
10. Assinaturas respeitam fotografia de usuários, vigências, precisão decimal e vencimentos; primeiro ciclo proporcional somente após DC-02.

A aprovação de cada módulo depende de seus requisitos e critérios de aceite do Documento 02, além dos testes técnicos pertinentes.

### 12.1. LOGIN-RL-01 — prova futura da MVP-03B

Executar integralmente LOGIN-RL-01-CA01–CA27 do Documento 02 com PostgreSQL 18 descartável, migrations reais, runtime restrito, HTTP NestJS/Fastify e BFF Next.js. Provar especialmente admissão conjunta, ordem de locks, falha de commit, reset com conclusões fora de ordem/nova geração, relógio após espera, ausência de lookup/scrypt em bloqueadas, reinício/múltiplas instâncias, expurgo concorrente e preservação de RLS/sessões. Complementar com medição controlada de enumeração temporal, desempenho e crescimento, sem carga/força bruta em produção. Scripts disponíveis nos pacotes devem ser usados na implementação; existência de suítes anteriores não comprova estes cenários novos. Nesta MVP-03A não se executam testes de implementação, lint/build ou migrations para simular entrega inexistente; validar apenas diff, links, parâmetros e preservação documental.

## 13. Rastreabilidade por domínio

| Documento 02 | RFs | Cobertura arquitetural |
|---|---|---|
| 01 — Multi-tenancy | RF-001–018 | §§ 5, 7, 12 |
| 02 — Autenticação | RF-019–035 | §§ 6, 12 |
| LOGIN-RL-01 — MVP-03A → MVP-03B #71 | RF-019; RNF-010/015/016/017; LOGIN-RL-01-R01–R10; P-06/DC-07 | §§6.1, 7.1, 10.1, 11.1, 12.1, 14; LOGIN-RL-01-CA01–CA27 |
| 03 — Super Admin | RF-036–051 | §§ 4, 5, 9 |
| 04 — Empresas e filiais | RF-052–067 | §§ 5, 7, 8 |
| 05 — White-label | RF-068–083 | §§ 8, 10 |
| 06 — Produtos e categorias | RF-084–097 | §§ 7, 8 |
| 07 — Estoque e transferências | RF-098–117 | §§ 5, 7, 8 |
| Adendos LF-01/RC-01 — locais e reconciliação | LF-01-R01–R12; RC-01-R01–R07 | §§ 5, 7, 8.3, 9, 12; LF-01-CA01–CA10; RC-01-CA01–CA06 |
| 08 — Vendas e caixa; VND-01–VND-09 | RF-118–143; RN-145–175; RNF-082–097; CA-62–74 | §§ 7, 8.4, 9, 12, 14; adendo do Documento 02 v1.5 |
| 09 — Ordens de serviço | RF-144–165 | §§ 6–8, 10 |
| 10 — Auditoria | RF-166–178 | §§ 7, 9, 12 |
| 11 — Assinaturas | RF-179–192 | §§ 8, 9, 12 |
| MOD-01 — Fundação modular (#137 → #138) | MOD-01-R01–R10, MOD-01-CA01–CA07 | §§ 4, 5–7, 9–12, 17 |

Esta é rastreabilidade **por domínio**, não comprovação de associação individual RF → RN/RNF/CA. P-09 e P-10 do Documento 02 continuam abertas nos respectivos marcos editoriais. O adendo transversal de segregação comercial e transferência excepcional é coberto expressamente nos §§ 5 e 9.

## 14. Registro de decisões complementares e marcos

| ID | Estado após deliberação | Marco obrigatório |
|---|---|---|
| DC-01 | Aprovada em 21/09/2026 e complementada em 23/10/2026: identidade estável da unidade, IMEI opcional, formato, `trim()`, Luhn, unicidade global e erros neutros | P-08 resolvida no alcance da Issue #53; aplicar antes do estoque de aparelhos |
| DC-02 | Pendente de definição comercial: fórmula de proporcionalidade SaaS | Antes do cálculo do primeiro ciclo (P-02) |
| DC-03 | Aprovada: decimal, `HALF_UP` e vencimento em meses curtos | Aplicar nos cálculos; pontos de arredondamento proporcional dependem de DC-02 |
| DC-04 | **APROVADA**: matriz de campos cadastrais conferida e invariantes de Empresa, Filial e CNPJ formalizados no Documento 02, seção 4.1 | Aplicar antes das APIs cadastrais afetadas |
| DC-05 | **Resolvida documentalmente em 05/12/2026:** VND-01–VND-09 e fronteiras técnicas consolidadas; aprovação funcional de Matheus e revisão cruzada de Pedro confirmada pelo responsável. Não há implementação ou testes atestados. | Implementar, migrar e validar na #84; integrar interface na #89 |
| DC-06 | **Resolvida documentalmente em 05/11/2026:** invariantes arquiteturais, estados e fronteiras transacionais de OS consolidados; Matheus Pereira da Silva aprovou expressamente os cinco parâmetros residuais de P-05. S04-01 concluída em especificação, sem implementação atestada; revisão técnica nas issues de implementação, sem atribuir aprovação a Moretto ou Hayashida. | Implementar e validar nas issues de OS; regra de bloqueio financeiro após integração com caixa será decidida na issue específica |
| DC-07 | **Parcialmente resolvida documentalmente em 05/12/2026 (revisada em 12/12/2026 para dev local isolado):** LOGIN-RL-01 e topologia confiável aprovadas por Matheus, com `LOGIN_RATE_LIMIT_ENABLED=false` restrito a desenvolvimento local isolado sem proxy externo e proteção habilitada por padrão e obrigatória em homologação/produção; revisão cruzada de Pedro prevista. Preservadas as resoluções anteriores de auth/convites/recuperação/Minha Conta; demais políticas de segurança não são encerradas. | #71 implementa e testa; validar topologia e produção conforme §§6.1/11.1; demais parâmetros mantêm seus marcos (P-06) |
| DC-08 | AUD-01–06 aprovadas funcionalmente; implementação e testes locais na MVP-10; validação jurídica/de privacidade pendente | Condicionante de produção aberta (P-01); procedimento autorizado de eliminação ainda pendente |
| DC-09 | Inspeção técnica **somente de leitura concluída**; estrutura, dependências/versões e compatibilidade NestJS/Fastify foram verificadas | Marco histórico: a fundação de persistência foi implementada e validada posteriormente, conforme backend/README.md |
| DC-10 | Locais e saldos por local aceitos pela equipe; reconciliação confirmada por Pedro em 23/10/2026, conforme LF-01/RC-01 | Aplicar na #62/#55/#57; P-11 resolvida documentalmente, implementação e validação ainda necessárias |

**Outras pendências do Documento 02:** P-03 (correspondência/deduplicação de produtos) antes de transferências; P-09 (rastreabilidade individual) e P-10 (revisão da redação reconstruída) nos marcos editoriais do catálogo. Nenhuma é declarada resolvida pela complementação da DC-01.

**DC-09 — resultado histórico da inspeção:** a estrutura real, os `AGENTS.md` existentes, as dependências/versões, a compatibilidade NestJS/Fastify e a viabilidade documental do contexto RLS foram verificados em modo somente leitura. Depois dessa inspeção, a fundação de persistência, migrations e testes de RLS foi implementada; ver `backend/README.md` para a prova histórica da Sprint 01. Isso não valida automaticamente os módulos posteriores.

## 15. Riscos e condições de execução

| Risco | Controle obrigatório |
|---|---|
| Vazamento entre tenants por RLS/pool | Contexto na transação, credenciais restritas e testes cruzados |
| Super Admin excessivamente privilegiado | APIs e consultas administrativas específicas, sem acesso operacional genérico |
| Concorrência e repetição | Transações, bloqueios, restrições e idempotência |
| Auditoria incompleta ou exposição comercial | Registro atômico, classificação e filtragem anterior a contagens |
| Divergência de cálculos SaaS | Não implementar proporcionalidade antes de DC-02; testes determinísticos |
| Arquivos privados expostos | Autorização independente do RLS |
| Incompatibilidade de versões | DC-09 concluída; prova autorizada de integração antes da fundação |
| Perda de dados | Backups e restauração testada |

Não há decisão arquitetural adicional identificada como bloqueante **para aprovação documental**, que foi confirmada pela equipe em 21/09/2026. Pendências comerciais, jurídicas e de especificação continuam bloqueantes para seus respectivos marcos de implementação ou produção.

## 16. Aprovação e encaminhamento

**Deliberação registrada em 21/09/2026:** a equipe confirmou a arquitetura descrita neste documento, com banco PostgreSQL compartilhado para Super Admin e sistema e backend NestJS utilizando Fastify. DA-01 a DA-04 e DC-01/DC-03 permanecem aprovadas; nenhuma funcionalidade do Documento 02 foi retirada. As demais decisões e P-01 a P-10 conservam seus estados e marcos expressos na seção 14. RLS, sessões, transações e auditoria são controles obrigatórios.

**Deliberação complementar registrada em 23/10/2026:** a equipe aprovou as convenções da DC-01 aplicáveis à Issue #53 e resolveu a P-08 no alcance de identidade da unidade física e de representação, normalização, validação, opcionalidade, unicidade e confidencialidade do IMEI. As demais decisões e pendências conservam seus estados e marcos.

**Revisão 1.5 registrada em 23/10/2026:** incorpora DC-10 conforme as decisões aceitas pela equipe na #62 e a reconciliação confirmada por Pedro para a #55, com fonte funcional no Documento 02 versão 1.2, adendos LF-01/RC-01. Preserva as aprovações anteriores e não resolve pendências comerciais, jurídicas ou de módulos não relacionados. P-11 está resolvida no alcance documental de RC-01; implementação e validação permanecem necessárias.

**Situação nesta consolidação normativa de 05/11/2026:** o cabeçalho declara revisão 1.6 após o adendo CSV-01; o caminho histórico `docs/arquitetura/03-arquitetura-tecnica-v1.4.md` permanece para compatibilidade dos links. Em 04/11/2026, Matheus Pereira da Silva aprovou expressamente a especificação funcional `S04-01-OS-v0.2.md`; em 05/11/2026, orientou formalmente que sua aprovação constitui a decisão funcional necessária para a S04-01, dispensando nova rodada de aprovação por Moretto e Hayashida e remetendo a revisão técnica às futuras issues de implementação. Matheus aprovou expressamente os cinco parâmetros residuais em 05/11/2026, encerrando a S04-01 em especificação. Não se atribui aprovação da especificação aos demais integrantes, e esta consolidação não comprova código, migração, integração ou testes executados.

### S04-01 e DC-06 — invariantes arquiteturais e parâmetros funcionais aprovados

**Invariantes arquiteturais consolidadas para o módulo de Ordem de Serviço (DC-06):**

- **Contexto, RLS e segregação operacional:** toda escrita de OS utiliza o `AuthorizedTenantTransactionExecutor` com `empresa_id` derivado da sessão autenticada, `filial_id` ativa e modo `READ_WRITE` na mesma transação/conexão PostgreSQL sob RLS. O contexto `Todas as filiais` é restrito a `READ_ONLY` para administrador da empresa. Super Admin não possui acesso a tabelas, consultas ou rotas operacionais de OS.
- **Decomposição de estados e versionamento imutável:** a modelagem separa três dimensões articuladas por invariantes: (1) estado operacional da OS (`RECEBIDA`, `EM_DIAGNOSTICO`, `AGUARDANDO_DECISAO`, `AUTORIZADA`, `EM_EXECUCAO`, `EM_TERCEIRO`, `PRONTA_PARA_RETIRADA`, `RECUSADA_AGUARDANDO_RETIRADA`, `ENCERRADA`) acompanhado do motivo de encerramento (distinguindo reparo realizado de orçamento recusado); (2) versões imutáveis da proposta (`RASCUNHO`, `AGUARDANDO_DECISAO`, `AUTORIZADA`, `RECUSADA`, `SUBSTITUIDA`), onde qualquer mudança material publica nova versão `vN+1`, marca `vN` como `SUBSTITUIDA` na mesma transação e bloqueia decisão ou execução técnica sobre versão substituída; e (3) eventos cronológicos verificáveis de custódia física (recebimento na filial, envio a prestador terceiro, retorno do terceiro à filial e entrega ao cliente).
- **Links públicos de decisão e concorrência:** o link individual utiliza token opaco aleatório de alta entropia, persistido exclusivamente por hash no PostgreSQL e nunca registrado em texto puro em logs ou auditoria. Leituras públicas (`GET`) não produzem decisão nem concedem sessão no Korus. A confirmação explícita (`POST`) verifica atomicamente no banco — sob bloqueio ou atualização condicional — o hash do token, a versão exata `vN`, a vigência temporal, a ausência de consumo prévio e o estado `AGUARDANDO_DECISAO`, consumindo o link uma única vez e rejeitando decisões concorrentes conflitantes. O link vence 48 horas após a emissão. A proposta não expira automaticamente pelo tempo e permanece `AGUARDANDO_DECISAO` até autorização, recusa ou substituição; a reemissão respeita a versão vigente e não revalida links anteriores.
- **Fronteira transacional com estoque e custódia:** o equipamento do cliente é mantido exclusivamente nos registros de custódia da OS e jamais ingressa como produto, unidade física ou saldo do estoque da loja (inclusive de terceiros). Não há reserva antecipada de peças no MVP. O consumo de peça de reparo ocorre somente em `EM_EXECUCAO` sob autorização vigente da proposta, invocando participante transacional do módulo de estoque na mesma transação/conexão autorizada, com chave idempotente do uso, validação de produto recebido e local físico elegível da filial, baixa única sem saldo negativo e rollback conjunto (OS, movimento de estoque e `auditoria.append`) diante de qualquer erro. Estorno de baixa é auditado e idempotente; devolução ao saldo disponível exige conferência física, condição adequada da peça e autorização conforme as permissões do estoque.
- **Fronteira com caixa:** enquanto o módulo de caixa não estiver implementado e integrado, o módulo de OS persiste apenas as condições/referências financeiras da proposta, sem criar lançamentos de pagamento fictícios e sem bloquear a transição de retirada por ausência de caixa. Quando integrado, cada pagamento efetivo (sinal ou saldo) vinculará atomicamente a OS a um caixa aberto selecionado da filial, com proteção idempotente contra duplicidade. A eventual regra de bloqueio financeiro da retirada após essa integração será decidida na issue específica.
- **Auditoria transacional e verificação mínima:** toda mutação persistida de OS, proposta, link (sem segredo), atribuição de técnico, custódia/terceirização, consumo de peça, garantia e retirada grava `auditoria.append` na mesma `TransactionClient`, com mascaramento adequado e exclusão de tokens. A suíte futura de persistência e HTTP/E2E deverá comprovar isolamento RLS entre empresas e filiais, rejeição de versão `SUBSTITUIDA`, rejeição de link expirado/consumido/revogado, serialização de decisões simultâneas, baixa única de peça com rollback conjunto e integridade cronológica da custódia.

**Parâmetros funcionais complementares aprovados por Matheus em 05/11/2026 (P-05/DC-06 resolvidas documentalmente):**
- **Link e proposta (`OS-D04`):** TTL de 48 horas desde a emissão, sem expiração temporal automática da proposta; reemissão somente para a versão vigente, sem revalidar links anteriores.
- **Permissões (`OS-D02`/`OS-D06`/`OS-D07`):** operacional da filial ativa pode atender, registrar os demais eventos de custódia e publicar administrativamente a proposta. Envio e retorno físicos de prestador externo, diagnóstico técnico, inclusive abertura para inspeção, e execução técnica são restritos ao técnico atribuído ou Administrador no contexto da filial ativa; autorização é verificada no backend em cada comando. Somente Administrador atribui técnico; Super Admin não acessa a OS.
- **Peças (`OS-D03`/`OS-D09`):** nenhuma reserva antecipada no MVP; baixa apenas no uso efetivo após autorização válida; estorno auditado e idempotente, com devolução ao saldo disponível condicionada à conferência física, condição adequada e permissões do estoque.
- **Garantia (`OS-D01`/`OS-D08`):** vigência começa na entrega efetiva ao cliente, respeitados os direitos legais; `ENCERRADA` é terminal e retorno em garantia abre nova OS vinculada à original. Não se cria cancelamento administrativo sem tratamento da custódia física.
- **Evidência presencial e caixa (`OS-D05`/`OS-D10`):** registro estruturado por usuário autenticado com identificação do cliente/recebedor e comprovante evolutivo; assinatura, fotos e anexos opcionais. A regra de bloqueio financeiro após integração com caixa pertence à issue específica; antes dela, sem pagamento fictício e sem bloqueio de retirada apenas pela ausência do módulo.

Essas definições concluem a S04-01 em especificação. Implementação, migrações, integrações e verificação de código permanecem nas issues correspondentes.

**Revisão 1.7 — Issue #93 (13/11/2026):** por decisão expressa do responsável na finalização do PR #117, o parâmetro de permissões acima acompanha a revisão 1.4 do Documento 02. Mantidos NestJS/Fastify, PostgreSQL/Prisma/RLS, o contexto transacional por filial, a máquina de estados e as demais decisões da arquitetura. A mudança substitui apenas a autorização anterior de logística física por qualquer operacional da filial ativa.

**Revisão 1.8 — MVP-02/DC-05 (05/12/2026):** Matheus Pereira da Silva (@omaatheus) aprovou expressamente VND-01 a VND-09 e a neutralidade comercial do núcleo; a revisão cruzada de Pedro Hayashida (@Hayasshida) foi confirmada pelo responsável funcional nesta solicitação, sem link, assinatura ou horário informado. O adendo VND do Documento 02 v1.5 é a fonte funcional; a seção 8.4 registra fronteiras técnicas, adaptações exigidas e provas futuras. DC-05 fica resolvida em especificação, sem comprovar implementação, migrations, integração, testes ou homologação. A aprovação formal ainda deverá ser registrada na issue antes de seu encerramento; #84 e #89 permanecem issues de implementação.

**Revisão 1.9 — MVP-03A/DC-07 (05/12/2026):** Matheus Pereira da Silva (@omaatheus) aprovou funcional e tecnicamente a política de rate limit do login e a topologia confiável especificadas em LOGIN-RL-01 do Documento 02 v1.6. Pedro Hayashida (@Hayasshida) tem revisão cruzada prevista, sem aprovação presumida. A auditoria identificou compatibilidade arquitetural e lacunas de implementação/infraestrutura, registradas no contrato de autenticação e nos §§6.1/7.1/10.1/11.1/12.1/13/14. DC-07/P-06 parcialmente resolvidas apenas no recorte especificado, sem encerrar políticas de senha, convites, recuperação, CSRF, sessões ou retenção. Implementação/testes na #71. Nenhum schema, migration, código, configuração real ou homologação é atestado por esta revisão; as ressalvas de identificação de IP e de produção permanecem. Preservados os adendos MVP-02, S04-01 e DC-11.

**Revisão 1.10 — Desenvolvimento local isolado e diagnóstico de inicialização em LOGIN-RL-01 (12/12/2026):** por autorização expressa de Matheus Pereira da Silva (@omaatheus), formaliza `LOGIN_RATE_LIMIT_ENABLED` (padrão `true`; `false` aceito exclusivamente em desenvolvimento local isolado validado por múltiplos sinais independentes de banco, serviços HTTP locais, runtime e ausência de proxies/HTTPS) e o diagnóstico determinístico de configuração na inicialização do backend, removendo a dependência de `local-login-proxy.mjs` sem criar migration complementar nem alterar os controles obrigatórios de homologação e produção. DC-07 e P-06 permanecem parcialmente resolvidas.

### DC-11 — Anexos privados das ordens de serviço (03/12/2026)

A autorização de implementação local adota a [issue #66](https://github.com/korus-erp/korus-erp/issues/66), originada da [#119 acadêmica](https://github.com/STATURETECH/LTD.2026.2.031/issues/119), como fonte funcional substituta do arquivo de 14/11/2026 indisponível. Esta decisão especifica o armazenamento de evidências do Domínio 09. O aceite de produção e as dependências #75, #76 e #78 continuam sujeitos às respectivas avaliações.

**Armazenamento e metadados.** Cloudflare R2 Standard privado recebe uma representação por anexo, por HTTPS e com criptografia nativa em repouso. O backend usa AWS SDK S3 v3, região `auto`, credenciais do bucket e quatro operações internas (PUT, HEAD, GET e DELETE). A chave é gerada pela aplicação com IDs de empresa, filial, OS e anexo. O PostgreSQL armazena os vínculos, autor, etapa, tamanhos, tipos, dimensões, hashes, estado e histórico de exclusão. O hash da entrada serve à idempotência e o do resultado à confirmação de integridade. Nome original, conteúdo, URL e credenciais ficam fora das projeções públicas e da auditoria. As FKs compostas e o RLS forçado protegem as linhas. Cada acesso ao objeto exige sessão opaca e autorização no backend.

**Upload e entrega (correções de 05/12/2026).** O BFF bloqueia a funcionalidade desabilitada antes de consultar sessão ou ler o corpo, mantém cookie HttpOnly, valida Origin e limita o envelope a 10.016.384 bytes. Imagens têm visualização autenticada; PDFs somente download com `attachment`. HEAD recebe 405 sem GET ao R2 ou auditoria de download. Há quatro admissões de upload por instância, uma por empresa, mantendo os buffers contabilizados até a transferência terminar. O semáforo de CPU cobre somente o subprocesso: um worker, fila FIFO limitada e espera de até 10 s. Recebimento expira em 30 s, processamento em 45 s; a vaga só é liberada após fechamento efetivo do filho, com SIGKILL. O worker recebe ambiente mínimo, V8 de 192 MiB, Sharp sem cache e com uma thread. Supervisão amostrada de RSS em Linux/Windows interrompe acima de 384 MiB; não é limite rígido de SO nem substitui ensaio em contêiner. Limites: 25 MP, eixos de 12.000 pixels, 6,25 MP para 16 bits, 10 processamentos por usuário e 30 por empresa por minuto. O R2 admite oito transferências, no máximo seis downloads e duas operações simultâneas por tenant; downloads têm cancelamento e prazo total de 60 s, reservando capacidade para operações de controle. Homologar memória agregada, CPU, transporte de 10 MB e concorrência na topologia real antes de produção.

**Processamento.** Extensão, MIME, assinatura e estrutura devem coincidir. Todas as imagens armazenadas são recodificadas pelo Sharp, orientadas por EXIF e convertidas para sRGB; GPS/EXIF/XMP e perfis de entrada não são copiados. WebP lossless e PNG concorrem por tamanho com conferência dos pixels orientados. Quando ambos são inviáveis, JPEG qualidade 92 com amostragem 4:4:4 pode ser usado para imagens de 8 bits sem transparência, preservando dimensões. `compressaoComPerdas` persistido e projetado informa a alteração; não se exige igualdade de pixels do JPEG recodificado. Quadros múltiplos e conteúdo inválido continuam recusados.

A inspeção PDF usa o grafo JSON do qpdf, incluindo trailer e dicionários XRef/ObjStm, em lugar da enumeração incompleta do pdf-lib. O perfil recusa conteúdo ativo, anexos embarcados, criptografia, referências externas e filtros residuais não suportados; atributos `/A` de acessibilidade e `/Prev` de bookmarks passivos não são bloqueados globalmente. A saída de inspeção é limitada durante escrita a 70 MB, com teto agregado de 50 MB de streams descomprimidos, 100.000 nós, profundidade 80 e 1.000 páginas. Bytes originais do PDF são preservados. Atualizações incrementais passivas são avaliadas pelo grafo resolvido, sem proibição indiscriminada de `/Prev`. O qpdf-wasm comunitário permanece nesta implementação local; a troca pelo qpdf oficial foi avaliada e permanece requisito de revisão de cadeia de fornecimento antes da produção, sem instalação de dependência de sistema nesta etapa. A inspeção estrutural não declara o PDF seguro. Antimalware continua bloqueio obrigatório; não há CDR ou serviço externo de visualização.

**Consistência.** Reservar na transação autorizada com lock da OS e índice único parcial sobre uma vaga entre 1 e 15. O PUT condicional usa uma chave exclusiva e MD5 de transporte. O SDK faz uma única tentativa de PUT, sem sobrescrever objetos existentes. A aplicação confere tamanho e SHA-256 por GET condicional antes de ativar e auditar atomicamente, sem HEAD redundante. Erros de comunicação retornam 503 com mensagem pública fixa, e `LIMPANDO_UPLOAD` responde 410 à repetição da chave, permitindo novo envio explícito. Cada GET ao R2 leva If-Match com o ETag opaco daquela gravação, inclusive nas leituras posteriores. Uma substituição do objeto com outra versão impede sua entrega. Nenhuma transação fica aberta durante acesso ao provedor. A exclusão registra intenção, ator e justificativa antes do DELETE. A finalização exige confirmação de ausência por HEAD. Credenciais inválidas, timeout e erro de auditoria deixam trabalho recuperável. Procedimentos SQL restritos fornecem ao reconciliador somente operações vencidas ou em exclusão e exigem o token do lote para finalização. Atores técnicos e humanos permanecem distinguíveis e usam o mesmo formato de evento. A migration incremental `20261205010000_os_anexos_correcoes` reforça transições, autoria, imutabilidade e auditoria diferida na mesma transação, mantendo FORCE RLS e privilégios mínimos. Reserva e ativação bloqueiam a OS para serializar com o encerramento; em `ENCERRADA` não há upload e a exclusão excepcional exige administrador. A exclusão síncrona recebe concessão inicial de cinco minutos. Upload falho recebe uma confirmação tardia adicional após dez minutos; confirmada a ausência, `revisar_em=NULL` retira a operação da fila e do índice. Falhas conservam as retentativas; exclusões têm prioridade. Não há limpeza de objetos ativos nem expurgo de evidências.

**Operação e privacidade.** O conteúdo pode incluir imagens do aparelho, documentos, identificadores e dados incidentais de clientes. Aplicar finalidade e minimização, documentar acesso, localização, contrato, papéis e fluxo internacional do provedor, validar conservação e término de tratamento e revisar medidas de segurança. A retenção definitiva e a preservação dos originais aguardam avaliação; nenhum prazo automático é estabelecido nesta etapa. Nesta etapa os objetos têm uma única cópia ativa, com risco de perda irrecuperável aceito pelo responsável. Não há backup, replicação ou restauração de anexos, nem lifecycle sobre objetos ativos. Recuperação de operações interrompidas é parte do fluxo transacional. As exigências gerais de backup do PostgreSQL continuam em vigor. Referências de avaliação incluem os arts. 6, 15, 16, 33 e 46 da [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) e a [Resolução CD/ANPD nº 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024).

**Segregação de desenvolvimento.** O bucket `korus-os-production-private` pode ser compartilhado por autorização expressa. `OS_STORAGE_NAMESPACE` é um UUID v4 exclusivo e estável gerado no backend para o ambiente; a chave recebe `development/<namespace>/` antes da hierarquia de tenant. O adapter rejeita qualquer chave fora desse prefixo, e o reconciliador filtra o mesmo prefixo no PostgreSQL. Não se listam/apagam prefixos inteiros. Testes usam conteúdo sintético e removem somente suas chaves exatas. O compartilhamento ainda tem risco residual de credenciais com alcance de bucket e de falhas administrativas; não equivale a isolamento físico. Objetos legados sem o prefixo ficam inacessíveis pelo adapter de desenvolvimento até revisão autorizada de procedência, sem mudança ou remoção automática.

A aplicação inicia com anexos desabilitados. O modo de produção recusa habilitação enquanto persistirem os bloqueios de infraestrutura, segurança e privacidade. Os contratos e procedimentos de homologação estão no [contrato de Ordens de Serviço](../../backend/src/ordens-servico/CONTRATOS.md#anexos-privados-da-issue-66).

**Revisão 1.10 — MVP-10 (12/12/2026):** complementa §9 e DC-08 com AUD-01–06 aprovadas por Matheus em 11/12/2026. Distingue decisão funcional, evidências técnicas e validação jurídica/de privacidade pendente. Preserva demais decisões, RLS e transações; não presume revisão cruzada de Pedro nem homologação de produção.

## 17. Garantias técnicas do MOD-01

Esta seção especifica as garantias de arquitetura do [MOD-01](../requisitos/02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138) para a #138. A revisão mantém DA-01–04, DC-05, LOGIN-RL-01, AUD-01–06 e os gates de segurança e release. A #138 escolhe os detalhes físicos e verifica as superfícies efetivamente disponíveis.

### 17.1 Configuração, fronteiras e auditoria

- Manter catálogo de capacidades estáveis com disponibilidade e dependências declaradas independentemente da configuração do tenant. Persistir configuração relacional com unicidade por empresa e código de módulo, vínculo íntegro com empresa e domínio booleano. O catálogo poderá evoluir com controle explícito de disponibilidade e defaults.
- Validar o grafo completo e o estado final no backend. Serializar ou detectar alterações concorrentes da mesma empresa, com nova validação na fronteira do commit e rejeição de escrita defasada. Preservar transações independentes entre empresas.
- Autorizar Super Admin em operação administrativa global de finalidade restrita. Limitar consultas e mutações à configuração modular e aos metadados permitidos, por capacidades administrativas explicitamente autorizadas. Usar runtime com grants mínimos e RLS `ENABLE`/`FORCE` nas relações de tenant, sem `BYPASSRLS`, cliente Prisma irrestrito ou contexto persistente no pool. Preservar a separação do [ADR 0001](../adr/0001-separar-transacoes-globais-e-tenant-scoped.md).
- Na mesma transação e conexão, gravar alteração efetiva, antes/depois, justificativa e auditoria administrativa. Derivar a autoria da sessão validada e aplicar minimização aos campos e à justificativa conforme §9. Uma falha em qualquer parte reverte a operação.
- Preservar o proprietário de cada entidade. Adaptadores e participantes reutilizam a mesma `TransactionClient` autorizada para efeitos transacionais. O booleano único de Vendas e Caixa não exige fusão de serviços, tabelas ou ledgers. A relação de dependências de produto não prescreve imports NestJS nem chaves estrangeiras entre os módulos.

### 17.2 Sessão opaca e consistência

- Na fronteira de autenticação existente, capturar a configuração consistente já confirmada no banco e criar a sessão na mesma transação. Coordenar concorrência com a atualização administrativa para impedir fotografias parciais. A fotografia persistida no servidor é imutável durante a sessão. Snapshot relacional ou referência a uma versão imutável são escolhas da #138, com a mesma garantia de persistência e coerência após reinício.
- Projetar em `GET /auth/session` as capacidades autorizadas derivadas da sessão validada. A API controla a autorização em cada operação. Cookies e headers atuam apenas conforme os contratos de transporte vigentes, sem autoridade sobre módulos. A troca de filial preserva a configuração da sessão e revalida seu escopo.
- A configuração comercial da sessão é um requisito cumulativo com autenticação, revogação, expiração, sessão única, inatividade, perfil, permissões, bloqueios, vínculo e estado da filial. Preservar Origin/CSRF e rate limit existentes. Uma atualização modular não revoga sessões de outros usuários, e o próximo login do próprio usuário segue a política de revogação vigente.

### 17.3 Fronteiras de acesso e operações internas

- Nas operações humanas de tenant, revalidar sessão, escopo, estado operacional e capacidade no backend por meio da fronteira autorizada existente. Usar `AuthorizedTenantTransactionExecutor` para autorização e contexto RLS na mesma transação e conexão das consultas e efeitos protegidos. Validar todos os pontos de entrada, inclusive acessos cruzados por contratos de aplicação, arquivos, histórico, exportações e agregações. Aplicar a autorização antes de projetar dados, contagens ou existência de registros.
- Preservar o contrato de erro MOD-01-R08, com 403, `MODULE_DISABLED`, mensagem padrão e `requestId`. O BFF de mesma origem preserva status e código e usa a sessão validada no contrato de backend. O frontend único usa capacidades autorizadas para menus, carregamento de widgets e acesso a páginas, com tratamento ao acessar URL direta e ao receber negação da API.
- Chamadas técnicas de expiração e manutenção usam suas fronteiras restritas e escopos vigentes, sem autorização genérica para ação humana. A expiração de reservas continua. Preservar, inclusive em concorrência, locks, idempotência, rollback, saldos, ledger, ordens de serviço e integridade de dados. O toggle não inicia fechamento, cancelamento, ajuste ou estorno. Os links públicos de propostas de OS consultam a configuração atual da empresa vinculada pelo fluxo autorizado, inclusive na fronteira de execução dos comandos. Coordenar a decisão modular com a validação do link, com respostas neutras e preservação dos estados terminais de links expirados, consumidos ou revogados.
- Em Clientes (#139), reutilizar o cadastro que atende ao PDV e o contrato de identificação opcional. Busca e cadastro exigem capacidade de Clientes, inclusive no fluxo de Vendas. Documentos próprios usam projeções históricas mínimas conforme MOD-01-R01, sem abrir consultas cadastrais por outro módulo. A identificação própria da OS continua preservada.
- Em White-label (#140), usar projeção mínima da identidade publicada, com isolamento por empresa, fallback Korus e tokens semânticos. O contrato da #76 mantém a marca Korus no login e fundamenta as superfícies autorizadas especificadas no §17.5. Documentos conservam sua autorização própria. O Super Admin conserva a marca Korus.
- Em Orçamentos (#141), aplicar o §17.6. Conversão requer autorização do destino e extensão própria dos contratos de Vendas, Estoque e Caixa no Bloco B.

### 17.4 Inicialização, migração e verificação

- Inicializar defaults elegíveis na criação transacional da empresa e primeira filial. Fazer backfill explícito após inventário das capacidades existentes, preservando históricos e integrações em uso. Uma configuração ausente, inválida ou inconsistente falha de modo fechado nas operações modulares.
- Preparar migrations incrementais, validação de registros e transição controlada para sessões anteriores à implantação. A #138 define uma estratégia verificável de transição e rollback que preserve dados e mantenha o controle de acesso durante a troca de versão. Registrar o efeito do rollback sobre alterações e sessões criadas após a ativação. Preservar a segurança vigente durante qualquer retomada.
- Usar testes unitários para matriz, disponibilidade e defaults. Provar em PostgreSQL 18 real, com runtime restrito, as FKs e unicidades, RLS/grants, backfill, inicialização, concorrência configuração/login, coexistência de fotografias, reinício e rollback conjunto com auditoria. Cobrir expiração de reservas e regressões de Catálogo, Estoque, PDV, Caixa e OS.
- Exercitar Fastify HTTP/E2E, BFF e frontend para 401/403/404/409 conforme contratos, `MODULE_DISABLED`, duas empresas, perfis e estados de filial, consulta direta e indireta, histórico, documentos, agregações e links públicos de OS. Evidenciar navegação e acessibilidade com capacidades reais autorizadas. Avaliar MOD-01-CA01–CA07 na #138, preservando as verificações e gates vigentes. A #137 documenta o contrato e seu escopo de teste.

### 17.5 White-label — contrato da #76

O [contrato da #76](https://github.com/korus-erp/korus-erp/issues/76) fundamenta o marco zero da [#140](https://github.com/korus-erp/korus-erp/issues/140). O Domínio 05 do Documento 02 define as opções de tema, limites de mídia, critérios de acessibilidade e regras de apresentação.

**Login e projeções.** O login apresenta a marca Korus e preserva LOGIN-RL-01, o BFF de mesma origem, Origin/CSRF, os erros vigentes e as sessões opacas. A projeção para o ambiente autenticado deriva a empresa e a habilitação da sessão validada. As superfícies autorizadas recebem somente versão, nome de exibição, ativos de marca mediados e tokens necessários. Rascunhos, dados cadastrais, chaves de objetos e segredos ficam restritos às suas fronteiras próprias. A página externa de autorização de OS valida o link e seu escopo antes de consultar o tema da empresa vinculada, com a habilitação vigente da empresa. Impressões e reimpressões consultam o tema publicado aplicável à autorização do documento. A representação de cada documento conserva suas regras de histórico. O PDF exportado é a representação gerada naquele momento.

**Configuração e API.** Administração global com perfil Super Admin, empresa alvo validada, operações de finalidade restrita, RLS forçada e grants mínimos. Identificar o ator pela sessão. Para cada empresa, persistir revisão de rascunho e versão publicada vigente com referências aos ativos validados. A base administrativa é `/super-admin/empresas/:id/white-label`.

| Método e caminho relativo à base | Contrato |
| --- | --- |
| `GET` | Consultar configuração, revisão do rascunho e versão publicada. |
| `PATCH /rascunho` | Atualizar os campos admitidos do rascunho com a revisão esperada. |
| `PUT /rascunho/logo` e `PUT /rascunho/favicon` | Validar e substituir o ativo no rascunho, condicionados à revisão esperada. |
| `GET /preview` | Projetar a revisão do rascunho para prévia opcional e isolada, com `Cache-Control: no-store`. |
| `POST /publicar` | Confirmar explicitamente a revisão esperada e publicar o tema validado. |

A consulta administrativa continua disponível com a capacidade desabilitada. As demais operações da tabela exigem a configuração vigente habilitada e retornam `403 MODULE_DISABLED` quando as demais autorizações são satisfeitas e a capacidade está desabilitada. Preservar o envelope também no BFF. Revisão divergente em mutação retorna `409 CONFLICT`. Validar as opções e o contraste no servidor antes da publicação. Publicar numa transação PostgreSQL com revalidação de autorização e revisão, mudança da versão ativa e auditoria atômica. Falha de validação, persistência ou auditoria mantém a versão anterior. Auditar ator, empresa, ação e alterações pertinentes de revisão, versão e referências internas, com a minimização de AUD-01–06.

**Ativos.** Usar Cloudflare R2 privado com bucket e credenciais próprios de White-label. Aplicar os limites do Documento 02, validar conteúdo real, recodificar e remover metadados antes de armazenar. Gerar uma chave nova no servidor a cada substituição. Verificar a disponibilidade dos objetos validados antes de publicar. Manter o I/O do R2 fora da transação de publicação e vincular somente ativos validados da mesma empresa. Entregar conteúdo por aplicação autorizada no escopo do rascunho ou da superfície que consome a publicação. Separar qualquer cache de ativos publicados por empresa e versão e preservar a validação de acesso. A limpeza é recuperável e remove apenas objetos que continuem sem referência de rascunho ou publicação, inclusive após falhas de comunicação. A DC-11 continua a reger os anexos privados de OS.

**Habilitação e fallback.** No ambiente autenticado, a decisão de acesso usa a fotografia da sessão. A versão do tema é consultada ao recarregar, independentemente dessa fotografia. A página externa usa a configuração vigente da empresa depois de autorizar a proposta. Consultas e renderizações que não tenham tema aplicável ou encontrem versão ou ativos inválidos usam a marca Korus. Desativar preserva rascunho e publicação, e reativar permite servir a última versão publicada válida quando a autorização da superfície se aplicar.

**Verificação na #140.** Exercitar os contratos observáveis pelo HTTP de Fastify e BFF, a autorização de pelo menos duas empresas e as transações em PostgreSQL com runtime restrito. Cobrir login neutro, versões concorrentes, auditoria e rollback, mídia inválida ou indisponível, rascunho isolado, habilitação e fallback, reimpressão, autorização por link e acessibilidade em componentes reais. Manter o aceite de produção e as verificações da DC-11 no escopo próprio de anexos de OS.

### 17.6 Orçamentos comerciais — Bloco A

Aplicar o [adendo ORC](../requisitos/02-catalogo-de-requisitos.md#adendo-orc--orçamentos-comerciais-bloco-a) e o [contrato A01](../../backend/src/orcamentos/CONTRATOS.md). A única dependência adicional de ORCAMENTOS é CATALOGO. Publicar a disponibilidade da superfície comprovada sem mudar defaults, configurações ou sessões. Revalidar ambas as capacidades no executor autorizado. Aplicar §§17.1–4 inclusive a acessos diretos e documentos. O consolidado administrativo só lê filiais ativas quando entregue. O Super Admin não opera propostas.

Usar tabelas próprias, FKs compostas de filial, produto e autoria, RLS forçada, privilégios mínimos e numeração atômica única por empresa. Preservar vendedor original e cada intervenção. Distinguir versão técnica, comercial e validade em Brasília. Serializar comandos repetidos, recuperar o resultado autorizado da mesma chave e rejeitar divergência ou edição obsoleta com 409. Gravar mutação e auditoria juntas. Manter documentos pessoais, nomes, observações, identificadores físicos e credenciais fora de eventos e logs.

Projetar catálogo vigente da filial sem custo, estoque ou exigência de caixa. Preservar captura e origem por linha, sem renovar prazo na edição. Quantidade inteira positiva, preço e frete NUMERIC(11,2), linhas e totais NUMERIC(30,2). Calcular no servidor com precisão exata e HALF_UP, trafegar strings decimais. Nunca criar reserva, cobrança, entrega, baixa ou movimento financeiro na proposta.

Nas jornadas seguintes, isolar integrações opcionais. Selecionar cliente empresarial conforme ADR 0003. Projetar saldo livre autorizado apenas para consulta. Preservar a versão emitida imutável durante revisão ou cancelamento, com validade, autorizações de preço e projeções fixadas na emissão. Separar prévia e emissão da renderização autenticada sob demanda. Usar tema publicado vigente com fallback Korus conforme §17.5 e ORC-23–31. Falha de renderização permite repetir o download sem nova emissão. Nenhuma rota pública. Exigir provas de ORC-41 por superfície antes do aceite.

### 17.7 Conversão integral de Orçamentos — extensão de DC-05 (§8.4)

Aplicar o [adendo do Bloco B](../requisitos/02-catalogo-de-requisitos.md#adendo-orc--conversão-integral-em-venda-bloco-b) e o [contrato de B01](../../backend/src/orcamentos/CONTRATOS.md) no alcance da #169.

- **Conferência (ORC-42–49, 55–56).** Revalidar no executor autorizado a sessão, empresa, filial ativa selecionada, vendedor e fotografia de ORCAMENTOS, CATALOGO, VENDAS_CAIXA e ESTOQUE. Cliente empresarial opcional conforme ADR 0003, com aviso e continuidade sem identificação se indisponível ou sem CLIENTES. Usar BFF de mesma origem, Origin/CSRF, resposta privada sem cache e envelope vigente. Conferir versão emitida atual, validade em Brasília, impedimentos, frete zero, caixa aberto, produtos vigentes e preços da origem e catálogo. Conferir distribuição integral explícita por local ativo da filial, saldo próprio livre e reconciliação de UUIDs únicos disponíveis conforme LF-01/RC-01. Informar solicitado e disponível sem reservar ou gravar tentativa.
- **Confirmação (VND-01/04/08/09, ORC-42–51, 54–56).** Serializar por origem e chave idempotente. Após bloqueios, repetir todas as validações, inclusive versões comercial e técnica, cliente e disponibilidade. Uma única transação e conexão autorizadas para venda, reservas integrais, vínculo de tentativa, recibo e auditoria AUD-01–06. Cada módulo realiza suas mutações. Falha reverte o conjunto. Repetição idêntica autorizada recupera o resultado. Impor no banco no máximo uma tentativa ativa e uma conclusão por orçamento, FKs compostas de empresa e filial, RLS ENABLE/FORCE e grants mínimos. Separar vendedor original, iniciador e autor da conclusão. Não registrar dados pessoais, IMEI, segredos ou texto livre sensível.
- **Carrinho (VND-07/02, ORC-46, 52–53, 59–60).** Vincular cada linha física à origem, preservar quantidade e preço unitário autorizado obtido no servidor, fixar a diferença para o catálogo na confirmação e separar adicionais a preço vigente. Aplicar DC-03, rateio integral e aprovação explícita de qualquer ajuste adicional se houver divergência, com invalidação por alteração material. Não modificar VND-03/05/06.
- **Ciclo (ORC-50–51, 54, 57–58, 64).** Impedir revisão, cancelamento da proposta e nova tentativa durante a tentativa ativa. Respeitar o prazo da primeira reserva, sem renovação. Preservar expiração técnica, operação da venda e atualização interna do vínculo mesmo sem acesso a Orçamentos. Conclusão única fixa CONVERTIDO inclusive após devolução ou cancelamento posterior. Sem conclusão, liberar nova venda somente se a proposta continuar elegível. Comprovar atomicidade, isolamento, corridas, expiração e regressões do PDV antes da liberação em B06. M01 permanece parcial até as provas integradas.
