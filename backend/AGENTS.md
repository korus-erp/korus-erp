# Backend Korus — organização do monólito

Siga o `../AGENTS.md`, o protocolo `../.github/AIP.md` e os Documentos
[01](../docs/requisitos/01-visao-e-escopo.md),
[02](../docs/requisitos/02-catalogo-de-requisitos.md) e
[03 §4.1, §§5–7, §9–12](../docs/arquitetura/03-arquitetura-tecnica-v1.4.md).
Implemente somente a issue atual. Não crie módulos futuros, endpoints ou decisões
comerciais para completar esta estrutura.

## Responsabilidades e dependências

- `AppModule`: composição NestJS e registro único do filtro por `APP_FILTER`.
- `EmpresasModule`: criação de Empresa e primeira Filial, no mesmo limite
  transacional. Filial permanece em `empresas/`; não há `FiliaisModule` vazio.
- `AuthModule`: autenticação, sessões opacas, controller e guard de sessão;
  usa os componentes de senha em `identidades/domain/`. Não duplicar identidade.
- `AuthorizationModule`: perfil, Empresa, Filial, leitura consolidada e
  `AuthorizedTenantTransactionExecutor`; depende de `AuthModule` e `DatabaseModule`.
- `DatabaseModule`: configuração e executores de transação. `PrismaService`
  permanece privado ao módulo; não exportar cliente irrestrito.
- `AuditModule`: fábrica de infraestrutura que vincula `AuditRepository` à
  transação recebida. Não abre conexão/transação, não depende de Empresas/Auth
  e não fornece consultas, alterações ou exclusões de eventos.
- `common/errors`: categorias da aplicação e adaptação HTTP segura.

Dependências Nest da fundação inicial (registro histórico, não lista exaustiva dos módulos atuais):

```text
App → Empresas → Database
              → Audit
App → Authorization → Auth → Database
                    → Database
App → Database
```

`src/app.module.ts` também registra módulos posteriores, incluindo administradores,
dashboards, categorias, produtos, estoque, locais, unidades físicas, Ordens de
Serviço, Caixa e Vendas. Consulte contratos, injeções e testes do módulo afetado.

Contratos de auditoria e erros podem ser consumidos pelos módulos de negócio.
Aplicação/domínio nunca importam implementações de persistência de outro módulo.
Somente adaptadores de infraestrutura usam a fábrica Prisma de auditoria e os
executores. Não criar `forwardRef`, ciclos ou dependências reversas de
Database/Audit para módulos de negócio.

## Fronteiras da fundação modular

- Para alterar configuração, sessão ou acesso modular, leia o [MOD-01](../docs/requisitos/02-catalogo-de-requisitos.md#adendo-mod-01--contrato-prioritário-da-issue-138) e o [Documento 03 §17](../docs/arquitetura/03-arquitetura-tecnica-v1.4.md#17-garantias-técnicas-do-mod-01). Valide catálogos, disponibilidade e dependências no servidor. Preserve a propriedade das entidades e use contratos internos na mesma transação para mutações coordenadas.
- Aplique a fotografia persistida no login aos pontos de entrada da operação. Revalide segurança, perfil e filial no executor autorizado, com RLS forçada e grants mínimos. Use capacidades restritas para gestão global e processos internos. Grave configuração e auditoria na mesma transação.
- Preserve expiração técnica de reservas, efeitos transacionais e os contratos vigentes de Vendas, Caixa, Estoque e OS durante desativação. A autorização dos links públicos de OS considera a configuração atual da empresa.
- Na #138, prove gates em HTTP/Fastify e RLS, concorrência configuração/login, backfill, rollback com auditoria e regressões transacionais em PostgreSQL real com runtime restrito.

Controllers tratam transporte e delegam; serviços de aplicação coordenam regras,
transações e auditoria; domínio protege invariantes; infraestrutura implementa
repositórios. Use classes com responsabilidades delimitadas, dependências
explícitas e DI NestJS. Prefira composição, sem interfaces de UseCase, heranças
ou camadas vazias. Preserve a estrutura saudável em `src/`.

## Persistência, tenant e participação transacional

O serviço depende do contrato de repositório e coordena seu callback transacional.
O adaptador cria `TransactionOperation` opaca via `prismaTransactionOperation`.
Somente infraestrutura recebe `Prisma.TransactionClient`.

Operações autenticadas usam o `AuthorizedTenantTransactionExecutor` sobre o
`TenantTransactionExecutor` existente, com contexto derivado da sessão e vínculos
validados. Escritas exigem filial ativa e `READ_WRITE`; consolidado é `READ_ONLY`.
Nunca converter IDs arbitrários da requisição em contexto confiável. O executor
revalida autorização e aplica `set_config(..., true)` na mesma transação/conexão;
as políticas RLS existentes complementam essa validação.

`InternalTenantTransactionExecutor` continua restrito à fundação interna
(criação inicial de empresa). `GlobalTransactionExecutor` é para operações sem
tenant e não contorna RLS. Não criar executor concorrente, transação aninhada,
middleware substituto de contexto, variável de sessão persistente ou bypass RLS.

Para adicionar um participante, exponha sua porta no contrato transacional do
caso de uso e componha o adaptador com o cliente já recebido. Nunca abra uma
segunda transação dentro do participante. Reutilize esse padrão em novos módulos
somente quando suas issues forem autorizadas.

## Auditoria obrigatória

Referência real: `CriarEmpresaService` → `EmpresasRepository.transaction` →
`EmpresasTransaction.auditoria.append`. Na infraestrutura, `PrismaEmpresasTransaction`
e `PrismaAuditRepositoryFactory.forTransaction` recebem a mesma instância de cliente.
O callback aguarda as mutações e `append`; só então o executor confirma. Propague
falhas para rollback conjunto, inclusive erros no commit. Não capture e ignore
falha de auditoria, use outra transação, interceptor, evento assíncrono ou
fire-and-forget para registrar mutação obrigatória.

O contrato `AuditEvent` inclui ator, ação, entidade/ID, resultado, classificação,
empresa/filial quando aplicável e antes/depois; o banco/Prisma geram horário e ID.
Informe ator humano como `{ tipo: 'USUARIO', usuarioId }`, sempre derivado da
identidade autorizada, e ator técnico como
`{ tipo: 'SISTEMA', identificadorTecnico }`, sem criar usuário, e-mail, senha ou
sessão fictícios. A criação inicial usa `korus.foundation` enquanto permanece um
serviço interno sem identidade autenticada integrada. Um futuro endpoint deverá
validar Super Admin antes de informar o usuário autenticado. Nos dois casos,
grave a mutação e `auditoria.append` com a mesma `TransactionClient` recebida.

Projete explicitamente os campos relevantes; nunca envie objetos inteiros de
requisição, usuário, credencial ou sessão. Não inclua segredos em campos de texto
livre. O adaptador exclui também chaves sensíveis aninhadas em antes/depois, como
defesa adicional; ele não consegue identificar um segredo escondido sob um nome
de campo arbitrário. O evento administrativo de criação registra status e criação
da primeira filial, sem reproduzir seu cadastro individual.

O runtime possui somente INSERT na tabela de auditoria. A política de INSERT usa
o contexto RLS existente: fundação interna administrativa sem filial selecionada;
operação tenant autenticada operacional com ator e filial correspondentes ao
contexto. Escrita global e leitura ficam fechadas nesta fundação. A classificação
comercial é representável para segregação futura, sem autorizar novos fluxos.
Não adicionar permissões genéricas de leitura. Futuras consultas deverão aplicar
§9 do Documento 03 antes de filtros/contagens. Correções são novos eventos, nunca
UPDATE/DELETE. AUD-01–06 definem funcionalmente retenção e acesso (MVP-10), com
validação jurídica/de privacidade pendente em DC-08/P-01. Não há expurgo automático
ou exportação de auditoria; consultas específicas existentes não concedem SELECT
genérico. As telas centrais #99/#100 permanecem adiadas.

## Erros e verificações

Ao criar, remover ou alterar uma rota HTTP, inclusive corpo, parâmetros, resposta,
status ou autorização definidos fora do controller, siga a [atualização do
inventário Postman](../postman/README.md#atualização-do-inventário). Atualize
coleção, exemplos, testes, cobertura e ambientes afetados na mesma entrega.
Execute `npm run check` em `backend/` antes de concluir e informe os contratos
revisados e o resultado de `postman:validate`. Inclua a persistência isolada
quando o contrato depender do banco.

Use `ApplicationError` para condições conhecidas: `VALIDATION` (400), `NOT_FOUND`
(404), `AUTHENTICATION` (401), `AUTHORIZATION` (403), `CONFLICT` (409), `INTERNAL`
(500). Exceções Nest existentes são traduzidas pelo filtro sem serializar seus
corpos; status HTTP adicionais, como 429 e 503, são preservados. Resposta:
`{ statusCode, code, message, requestId }`, com mensagem pública fixa.
Não registrar outro filtro global no bootstrap.

Erros inesperados, inclusive Prisma/SQL sem semântica conhecida, ficam INTERNAL.
Não converter todo erro de unicidade em conflito de negócio. O servidor registra
metadados permitidos (rota, resultado, status e requestId); não serializa exceção,
stack, causa, SQL, headers, cookies ou payload. A rejeição CSRF pré-controller usa
o mesmo serializador público, preservando sua proteção.

Use scripts existentes: `npm run lint`, `npm run typecheck`, `npm run build`,
`npm test`, `npm run test:e2e` e `npm run test:persistence:isolated`. O último
cria PostgreSQL descartável e aplica todas as migrations com credenciais separadas.
Não resete banco existente. Preserve testes RLS/tenant/auth/autorização; valide
commit conjunto, rollback nos dois sentidos, autoria/contexto, imutabilidade e
exclusão de segredos. Amplie a lista de suítes em `vitest.config.persistence.ts`
quando criar testes de persistência. Para isolar um cenário com timeout ou gerar capturas em navegador real, consulte [Validação local](../docs/agents/validacao-local.md). Revise `git diff --check` e informe resultados
reais. Não instalar dependências, modificar migrations antigas, fazer commit/push
ou alterar frontend fora de autorização explícita.
