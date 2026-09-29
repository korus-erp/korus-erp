# Transações de banco

Os módulos devem escolher explicitamente a fronteira adequada para cada operação de persistência:

- `TenantTransactionExecutor` é obrigatório para operações autenticadas sobre dados pertencentes a uma Empresa. Ele revalida usuário, perfil, empresa, filial e modo de acesso, aplica esse contexto na mesma transação e conexão e somente então executa o adaptador de persistência. Leituras consolidadas também tornam a transação `READ ONLY`.
- `InternalTenantTransactionExecutor` é reservado a operações internas de fundação que ainda não possuem uma sessão autorizada, como a criação atômica de uma Empresa e sua primeira Filial. Ele exige um `TrustedEmpresaId`, aplica somente `app.current_empresa_id` e não deve ser usado por casos de uso autenticados.
- `GlobalTransactionExecutor` é reservado a operações administrativas que não pertencem a uma Empresa. Ele não concede privilégios adicionais nem contorna RLS.

Serviços de aplicação não recebem o cliente Prisma nem chamam os executores diretamente. O serviço depende de uma porta de repositório do próprio módulo; o adaptador Prisma usa o executor adequado e converte o cliente transacional para o contrato do repositório. O `DatabaseModule` exporta contratos que aceitam somente `TransactionOperation`, uma operação opaca e independente do ORM. Apenas adaptadores de infraestrutura criam a implementação Prisma por meio de `prismaTransactionOperation`; o cliente transacional não aparece no contrato compartilhado nem nas camadas de aplicação e domínio.

O identificador entregue ao executor tenant-scoped deve vir de uma fonte interna confiável. Em operações autenticadas, o contexto deve ser derivado da sessão e dos vínculos autorizados, nunca tratado como autoridade apenas porque chegou em parâmetro do cliente. O executor revalida esse contexto antes da operação e o RLS volta a validá-lo em cada comando protegido.

Os contratos representam essa fronteira com os tipos opacos `TrustedEmpresaId` e `TrustedFilialId`, que não aceitam uma `string` comum. A conversão de produção permanece restrita aos componentes que validam a sessão e os vínculos autorizados.

Falhas na configuração ou na operação são propagadas e provocam rollback; não existe tenant padrão. Para compor uma mutação e sua auditoria, o adaptador fornece o mesmo `Prisma.TransactionClient` ao repositório de negócio e à `PrismaAuditRepositoryFactory.forTransaction`. O contrato transacional expõe `AuditRepository` à aplicação, que aguarda `append` dentro do callback. Nenhum participante abre outra transação. Veja `../empresas/infrastructure/prisma-empresas.repository.ts` e `../../AGENTS.md`. Isso não permite aninhar executores: novos participantes devem receber a transação já aberta na infraestrutura.

Testes de persistência devem usar PostgreSQL real. A suíte confirma a reutilização observando o mesmo PID em operações sequenciais e permite duas conexões para sobrepor transações concorrentes, verificar PIDs distintos e demonstrar que seus contextos não se propagam.

`test/tenant-transactions.persistence.e2e-spec.ts` mantém o exemplo interno `ConsultarContextoTenantService`, cujo adaptador usa `InternalTenantTransactionExecutor` para provar a fundação tenant-scoped sem simular uma sessão. O módulo de autorização contém o primeiro fluxo autenticado aprovado: o serviço depende de `AuthorizationRepository`, e o adaptador Prisma usa `TenantTransactionExecutor` por meio de `AuthorizedTenantTransactionExecutor`. Novos casos de uso devem repetir essa composição, sem injetar executores ou cliente Prisma nos serviços de aplicação.
