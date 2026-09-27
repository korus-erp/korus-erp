# Transações de banco

Os módulos devem escolher explicitamente a fronteira adequada para cada operação de persistência:

- `TenantTransactionExecutor` é obrigatório para dados pertencentes a uma Empresa. Ele valida o identificador, inicia a transação, aplica `app.current_empresa_id` na mesma conexão e somente então executa o adaptador de persistência.
- `GlobalTransactionExecutor` é reservado a operações administrativas que não pertencem a uma Empresa. Ele não concede privilégios adicionais nem contorna RLS. A criação atômica de uma Empresa e sua primeira Filial gera internamente o novo identificador e usa `TenantTransactionExecutor`, de modo que ambas as inserções já ocorram sob o contexto protegido desse novo tenant.

Serviços de aplicação não recebem o cliente Prisma nem chamam os executores diretamente. O serviço depende de uma porta de repositório do próprio módulo; o adaptador Prisma usa o executor adequado e converte o cliente transacional para o contrato do repositório. O `DatabaseModule` exporta contratos que aceitam somente `TransactionOperation`, uma operação opaca e independente do ORM. Apenas adaptadores de infraestrutura criam a implementação Prisma por meio de `prismaTransactionOperation`; o cliente transacional não aparece no contrato compartilhado nem nas camadas de aplicação e domínio.

O identificador entregue ao executor tenant-scoped deve vir de uma fonte interna confiável. A autenticação futura deverá derivá-lo da sessão e dos vínculos autorizados, nunca tratá-lo como autoridade apenas porque chegou em parâmetro do cliente. O executor aplica o contexto, mas não substitui autenticação ou autorização.

O contrato representa essa fronteira com o tipo opaco `TrustedEmpresaId`, que não aceita uma `string` comum. Enquanto a autenticação está fora do escopo, não existe conversor de produção. A integração futura deverá manter a conversão para esse tipo restrita ao componente que validar a sessão e os vínculos autorizados.

Falhas na configuração ou na operação são propagadas e provocam rollback; não existe tenant padrão. A estratégia de composição entre transações tenant-scoped não é definida nesta issue e deve ser decidida antes de um caso de uso depender dela.

Testes de persistência devem usar PostgreSQL real. A suíte confirma a reutilização observando o mesmo PID em operações sequenciais e permite duas conexões para sobrepor transações concorrentes, verificar PIDs distintos e demonstrar que seus contextos não se propagam.

Enquanto não existe um caso de uso tenant-scoped de produção aprovado, `test/tenant-transactions.persistence.e2e-spec.ts` contém o exemplo executável `ConsultarContextoTenantService`: o serviço depende da porta `ContextoTenantProbeRepository`, e seu adaptador Prisma usa `TenantTransactionExecutor`. Manter esse exemplo na suíte evita antecipar CRUD ou comportamento operacional; o primeiro caso de uso tenant-scoped aprovado deverá repetir essa composição em `src/`, sem injetar o executor no serviço de aplicação.
