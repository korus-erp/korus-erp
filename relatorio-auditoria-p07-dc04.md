# Auditoria P-07 / DC-04

## 1. Resumo executivo

A fundação técnica atual contempla o isolamento das tabelas de `Empresa` e `Filial` conforme os requisitos iniciais, mas os modelos cadastrais no Prisma estão essencialmente "secos" para a Empresa, concentrando nome, CNPJ, endereço e contato apenas na Filial. O fluxo de onboarding (através do serviço `CriarEmpresaService`) insere Empresa e sua primeira Filial de forma atômica utilizando os dados dessa filial, mas levanta ambiguidade sobre o que seria a "identidade da empresa" editável pelo Super Admin versus o "cadastro de filial" editável pelo administrador, visto que no banco a Empresa só possui IDs e Status. Adicionalmente, o frontend está utilizando mocks desatualizados com a estrutura de franquias já substituída. As APIs e DTOs de edição ainda não estão implementados, o que mitiga o risco atual, mas exige uma definição matricial para guiar o seu desenvolvimento com segurança.

## 2. Fontes normativas consultadas

- `docs/requisitos/01-visao-e-escopo.md`
- `docs/requisitos/02-catalogo-de-requisitos.md` (especialmente Domínios 01, 03 e 04)
- `docs/arquitetura/03-arquitetura-tecnica-v1.3.md` (especialmente §§ 5 e 8)
- Prisma Schema (`backend/prisma/schema.prisma`) e Migrations associadas
- `AGENTS.md` operacionais

## 3. Campos atuais de empresa

| Entidade | Campo | Onde foi encontrado | Estado atual | Origem normativa | Observação |
|---|---|---|---|---|---|
| Empresa | `id` | `schema.prisma` | técnico/interno | Arquitetura | UUID para referência |
| Empresa | `status` | `schema.prisma` | explicitamente exigido | RN-049 / RF-047 / RN-061 | `ATIVA` ou `BLOQUEADA` |
| Empresa | `createdAt` / `updatedAt` | `schema.prisma` | técnico/interno | Arquitetura | Timestamps de auditoria base |
| Empresa | `name` | Frontend (`dashboard.types.ts`) | dúvida que exige decisão | - | Usado no mock, mas sem contraparte na tabela Prisma `empresas` |
| Empresa | `type` (`principal`, `franchise`, `independent`) | Frontend (`dashboard.types.ts`) | histórico/obsoleto | Doc 01, sec 3.1 | Substituído por empresas 100% independentes |
| Empresa | `parentCompanyId` | Frontend (`dashboard.types.ts`) | histórico/obsoleto | Doc 01, sec 3.1 | Idem anterior |
| Empresa | `delinquent` | Frontend (`dashboard.types.ts`) | histórico/obsoleto | Doc 02 sec 2 | Excluído do MVP (bloqueio financeiro/inadimplência) |
| Empresa | `registeredAt` | Frontend (`dashboard.types.ts`) | derivado/gerado automaticamente | - | Reflete `createdAt` |
| Empresa | `accessState` | Frontend (`dashboard.types.ts`) | derivado/gerado automaticamente | - | Mapeia o `status` (ATIVA/BLOQUEADA) |

## 4. Campos atuais de filial

| Entidade | Campo | Onde foi encontrado | Estado atual | Origem normativa | Observação |
|---|---|---|---|---|---|
| Filial | `id` | `schema.prisma` | técnico/interno | Arquitetura | UUID |
| Filial | `empresaId` | `schema.prisma` | técnico/interno | Arquitetura | FK para isolamento |
| Filial | `nome` | `schema.prisma` | explicitamente exigido | RN-064 | String |
| Filial | `cnpj` | `schema.prisma` | explicitamente exigido | RN-064 | Char(14) - Validado |
| Filial | `endereco` | `schema.prisma` | explicitamente exigido | RN-064 | String |
| Filial | `contato` | `schema.prisma` | explicitamente exigido | RN-064 | String |
| Filial | `ativa` | `schema.prisma` | explicitamente exigido | RN-067 | Status operacional da filial |
| Filial | `createdAt` / `updatedAt` | `schema.prisma` | técnico/interno | Arquitetura | Timestamps |

## 5. Fluxo atual de criação de empresa + primeira filial

Em `backend/src/empresas/application/criar-empresa.service.ts`, o fluxo é atômico.
A classe recebe um DTO/Input consolidado `CriarEmpresaInput`, que possui um nó `primeiraFilial` contendo os campos: `nome`, `cnpj`, `endereco` e `contato`.
Dentro do serviço, uma transação `EmpresasTransaction` cria primeiro o registro da empresa de forma opaca (apenas inicializando `id` e `status: ATIVA`) e, em seguida, insere a filial apontando para essa empresa, completando com registro de auditoria sistêmica (`CRIAR_EMPRESA`).
A identidade base, no nível do backend atual, é extraída apenas dos dados informados para a "primeira filial".

## 6. Autorizações e contratos atuais

O backend possui autorizações estruturais e arquiteturais (`empresa_id` em queries via RLS e `InternalTenantTransactionExecutor`), mas **ainda não implementou controllers, DTOs de HTTP (entrada) ou validações finas para a "edição" da empresa ou da filial**.
- Arquivos verificados: Ausência de `.controller.ts` ou `.dto.ts` no diretório `empresas`.
- Não existe risco imediato de *mass assignment* via endpoint, pois não há endpoint de mutação cadastral operando diretamente sobre essas tabelas.
- As únicas interfaces de persistência atuais (`EmpresasRepository`) recebem objetos tipados e exatos limitando as propriedades escritas de acordo com a regra.
- O Super Admin não tem APIs para buscar dados individuais da filial, nem para editá-los.

## 7. Frontend e mocks existentes

A UI atual (especialmente em `frontend/src/features/super-admin/dashboard/data/dashboard-fixtures.ts`) reflete estruturas do modelo que foi descontinuado:
- Mocka campos `type` (`"principal"`, `"franchise"`, `"independent"`), `parentCompanyId` e `delinquent: boolean`.
- O dashboard lista dados de "inadimplentes".
Como especificado, a UI não dita requisitos, mas evidencia que o frontend precisará de adequação para não exibir esses dados ou esperar dados que o backend (segundo Doc 02 e Prisma) não enviará.

## 8. Vestígios históricos/obsoletos

- O arquivo `dashboard.types.ts` e `dashboard-fixtures.ts` no frontend mantêm as propriedades de hierarquia (franquias, empresa principal, empresa independente). Esse modelo foi expressamente substituído no "Documento 01, seção 3.1".
- A interface de inadimplência (`delinquent`, pendências `financial`) existe nos mocks, mas a integração bancária e bloqueio financeiro foram excluídos do escopo (Documento 02, seção 2).

## 9. Divergências entre documentação e implementação

| Item | Documentação vigente | Repositório atual | Impacto |
|---|---|---|---|
| Identidade da Empresa | O Super Admin edita a "identidade e status da empresa" (RN-049/RF-047). | O modelo `Empresa` tem apenas ID e status. Não tem nome, razaoSocial ou documento. | O Super Admin precisará editar os campos `nome` e `cnpj` de alguma tabela sem poder enxergar os "dados da filial" (RN-044/RN-078). |
| Hierarquia e Franquias | Modelo antigo foi substituído por uma única hierarquia simples de empresa-filiais. | Frontend tem tipos `principal`, `franchise`, `independent`. | Refatoração necessária nos componentes de tabela e cards do Super Admin do Frontend. |
| Inadimplência | Excluído do MVP, sem métricas financeiras. | Frontend possui e espera atributo `delinquent`. | O frontend pode quebrar ou mostrar métricas incorretas ao ligar à API. |

## 10. Campos que já podem ser classificados sem nova decisão

- `status` da Empresa: explicitamente exigido e responsabilidade exclusiva do Super Admin (RN-049).
- `nome`, `cnpj`, `endereco` e `contato` da Filial: explicitamente exigidos para o cadastro de filiais, operados pelo Administrador (RN-064 / RN-062).
- `ativa` da Filial: restrito à administração da própria empresa (inativar/reativar) (RF-061/RN-060).

## 11. Decisões que ainda precisam ser tomadas pela equipe

Para fechar P-07 / DC-04 e definir a matriz campo a campo de forma segura, a equipe precisa responder:

1. **O que compõe a "identidade da empresa" no banco de dados?** Visto que o modelo `Empresa` só possui ID e Status, se o Super Admin deve editar o nome e/ou documento da empresa sem ver o cadastro das filiais (como dita a RNF-021), deve-se migrar campos como "Razão Social/Nome Fantasia" para o modelo `Empresa` (ou extraí-los num modelo `IdentidadeEmpresa`)? Ou ele operará os dados da "Primeira Filial" limitando os campos retornados?
2. **CNPJ da Empresa vs. CNPJ das Filiais:** A RNF-043 exige integridade de CNPJ cadastrado. Uma matriz só para Filiais é suficiente, ou a Empresa mãe deverá ser ancorada a um CNPJ Raiz gerenciado pelo Super Admin? (Note que a RN-065 diz que o CNPJ da filial é editável pelo administrador e não sincroniza automaticamente).
3. **Divisão clara da Matriz:** Confirmar precisamente quais campos (Razão Social, Nome Fantasia, etc) o Admin poderá alterar sem acionar o Super Admin, e quais ficarão sob estrito controle administrativo da plataforma.

## 12. Arquivos que provavelmente precisarão ser atualizados após aprovação

- `backend/prisma/schema.prisma` (caso se adicione campos à Empresa)
- `backend/src/empresas/application/criar-empresa.service.ts`
- `backend/src/empresas/infrastructure/prisma-empresas.repository.ts`
- `frontend/src/features/super-admin/dashboard/model/dashboard.types.ts`
- `frontend/src/features/super-admin/dashboard/data/dashboard-fixtures.ts`
- `frontend/src/features/super-admin/dashboard/components/dashboard-content.tsx` (e adjacentes)

## 13. Conclusão

Sim, existe evidência suficiente no repositório e nas fontes normativas para produzirmos a proposta de matriz campo a campo, com a ressalva importante de que a estrutura atual do banco aglutina as informações cadastrais (`nome`, `cnpj`) **exclusivamente na tabela de Filial** (`backend/prisma/schema.prisma`), tornando abstrata a "identidade da empresa".
Para que a edição dessa matriz seja concretizada e P-07 encerrada, a decisão sobre a segregação ou duplicação de dados básicos entre `Empresa` e `Filial` será estritamente necessária, bem como a limpeza imediata das abstrações históricas obsoletas no diretório do frontend (`frontend/src/features/super-admin/dashboard/model/dashboard.types.ts`).
