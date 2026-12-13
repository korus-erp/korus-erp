# Korus · MVP-16 · Reservas na venda (#85)

Validação local de 13/12/2026 no Windows, branch `developer`, base `2e9bd464d2ae1950d354f8f38d3f7b3986b4622a`. A #84 estava encerrada e integrada pela PR #121. Escopo conferido com Documento 01 v1.0, Documento 02 v1.8 e Documento 03 v1.11. Nenhuma especificação normativa foi alterada.

## Resultado funcional

O vendedor edita o próprio carrinho. O administrador atua na filial ativa e configura o prazo. A inclusão captura nome e preço do produto. A primeira reserva fixa um vencimento absoluto segundo o relógio do PostgreSQL. Aumentos, trocas de unidade, reduções, remoções, vínculo de cliente e revisões administrativas preservam esse instante. Uma venda esvaziada ainda vence. Venda nunca reservada continua sem prazo.

Cada operação humana passa pelo `AuthorizedTenantTransactionExecutor`. Vendas coordena, Estoque aplica as invariantes e todos os participantes compartilham a mesma `TransactionClient`. A alteração, versão, recibo e auditoria são atômicos. O hash do comando normalizado e o ator identificam o replay autorizado. O resultado original permanece disponível após mudança de versão ou encerramento. A versão histórica não autoriza novas alterações.

### Persistência e dados legados

A única migration nova é [20261213010000_reservas_venda](../../backend/prisma/migrations/20261213010000_reservas_venda/migration.sql). Ela cria `reservas_venda` e `politicas_reserva` com ENABLE/FORCE RLS, vínculos compostos, restrições de quantidade, resolução e escopo, índices de pendências e de reserva ativa única por UUID. Acrescenta remoção lógica de item, instante de expiração executada, resposta histórica da chave de venda e saldos posteriores de reserva e trânsito no movimento. A representação de CONSUMIDA fica disponível para a #87.

A reserva QUANTIDADE cresce por novos registros. A redução parcial mantém o UUID do remanescente e cria um segmento LIBERADA com `origem_id`. UNIDADES usa um registro por UUID e preserva as interseções da seleção. O trigger de saldo movimenta apenas a diferença entre disponível e reservado de PROPRIO_LOJA. O físico local permanece constante. A validação diferida confere o item e sua cobertura no fim da transação. Replays de movimentos anteriores sem fotografia devolvem nulo nos campos desconhecidos.

**Prova incremental aprovada em shadow descartável.** O ensaio verificou recusa de reserva sem origem, divergência entre agregado e físico local e quantidade incompatível com unidades reconciliadas. A falha preservou a reserva sintética. O cenário compatível preservou usuário, filial, OS, proposta e auditoria. As fixtures são exclusivas do runner isolado. O ensaio também aplicou as migrations em banco limpo.

**Dados reais não verificados.** Nenhum banco existente foi migrado ou ajustado. Antes da implantação, conferir os dados do destino e reservar janela para locks e índices. Em caso de divergência, interromper a implantação e identificar empresa, filial, produto e local para deliberação. A migration não corrige saldos por inferência.

### Concorrência e integração

1. O comando humano revalida o contexto e serializa a chave. A abertura usa o caixa aberto. Edição, cliente e cancelamento exigem venda bloqueada, proprietário ou administrador e versão esperada. Chave já confirmada segue o caminho de leitura histórica.
2. Itens bloqueiam produto antes do local e dos saldos físico e agregado. O produto serializa a composição por UUID com estoque, OS, movimentos, correções e RC-01. O lock transacional por local também é usado na inativação. RC-01 inclui o catálogo, locais ordenados e a identidade das reservas na base de conferência. O produto continua protegido contra exclusão pelo saldo reservado e o local pelo físico.
3. Liberações de venda inteira seguram a venda, depois produtos e agregados por UUID. Dispensam alteração de posição física. O worker pula vendas ocupadas e revalida empresa e filial sob locks compartilhados. Confere as linhas de estoque bloqueadas antes de resolver a pendência.
4. Após esperas, `agora >= expiraEm` impede comandos novos. A rejeição deixa a liberação recuperável. O worker executa a transição em sua própria transação autorizada. A cobertura inclui duas instâncias que podem pular a mesma venda ocupada e voltar a encontrá-la no ciclo seguinte.
5. Para a #87, `VendasTransaction.prepararConsumo(id, versao)` bloqueia venda, produtos em ordem de UUID, locais ordenados, saldos físicos e agregados. Valida estado, prazo, itens e reservas ativas na transação aberta. O chamador deverá manter os locks, coordenar o caixa, conferir novamente a vigência e efetivar consumo, baixa e pagamentos atomicamente. Este ensaio termina na fronteira de preparação.

### Processamento técnico

O serviço Nest executa no início e a cada 60 segundos, sem navegador e sem sobreposição dentro da instância. Cada ciclo processa até 32 vendas em transações individuais, com espera de lock limitada a três segundos. A função restrita `korus_expirar_proxima_venda()` descobre o alvo em dados persistidos, ordena por prazo e UUID, usa `SKIP LOCKED` e retorna apenas um booleano. Expiração, liberação, versão, histórico e evento SISTEMA `korus.vendas.expiracao` são atômicos. Empresa bloqueada ou filial inativa congela o trabalho e mantém o vencimento original. Falha interrompe o lote atual e a pendência volta a ser elegível.

Configurar `VENDAS_EXPIRACAO_DATABASE_URL` em privado para o mesmo banco, com login dedicado NOINHERIT, NOBYPASSRLS e associação ao papel `korus_vendas_expiracao`. A aplicação usa `SET LOCAL ROLE` e não concede DML operacional ao papel técnico. Sem URL, produção recusa a inicialização e desenvolvimento emite aviso sem iniciar o job. Os testes usam login temporário do runner. Capacidade acima de 32 pendências por ciclo e indisponibilidade prolongada podem gerar atraso. O prazo continua valendo durante o atraso.

### Contratos para a #89

Base `/empresas/:empresaId/filiais/:filialId/vendas`. Ver [contratos completos](../../backend/src/vendas/CONTRATOS.md) e [inventário Postman](../../postman/COBERTURA.md). Nas mutações JSON usar `chaveIdempotencia` e `versaoEsperada`. Consultar a versão atual antes da próxima operação lógica e manter a chave e os dados originais em repetições.

| Método e rota relativa | Resultado |
|---|---|
| POST `/:vendaId/itens` | 201, produto e local, quantidade, seleção explícita para UNIDADES |
| PATCH `/:vendaId/itens/:itemId` | 200, quantidade e seleção finais, com reserva do incremento ou liberação da diferença |
| DELETE `/:vendaId/itens/:itemId` | 200, headers `Idempotency-Key` e `X-Versao-Esperada`, carrinho atualizado |
| POST `/:vendaId/cancelamento` | 200, cancelamento pré-conclusão, justificativa opcional |
| GET e PUT `/politica` | 200, administrador, EMPRESA ou FILIAL, 15 minutos por padrão, inteiro de 5 a 120, versão inicial 0 |
| GET `/:vendaId` e `/:vendaId/historico` | Detalhe com subtotal, reservas e UUIDs ativos, histórico com expiração automática |
| Consultas da filial com `paraVenda=true` | Produtos parcialmente livres, saldos por origem e UUIDs elegíveis, sem baixa dupla |

Os consumidores de estoque, locais e peças da OS distinguem o físico do livre. A tela do PDV, os descontos e aprovações, o ledger, pagamentos, devoluções, transferências e reservas antecipadas de OS permanecem fora da entrega.

## Matriz dos critérios de aceite

As referências V, O, U, J e M correspondem a [Vendas HTTP/PostgreSQL](../../backend/test/vendas.persistence.e2e-spec.ts), [OS](../../backend/test/ordens-servico.persistence.e2e-spec.ts), [regras unitárias](../../backend/src/vendas/venda.spec.ts), [ciclo do serviço](../../backend/src/vendas/expirar-vendas.service.spec.ts) e [prova de migration](../../backend/test/vendas-migration-proof.mjs). Os testes HTTP de reservas usam Fastify com PostgreSQL real. O teste de temporizador usa relógio controlado e substitui o acesso ao banco. A integração do processador usa a conexão PostgreSQL dedicada.

| # | Verificação | Evidência | Resultado |
|---|---|---|---|
| 1 | Disputa da última quantidade | V, duas vendas simultâneas, um 201 e um 409, saldo 0 livre e 1 reservado | Aprovada |
| 2 | Disputa do UUID | V, duas tentativas sobre a mesma unidade e única vencedora | Aprovada |
| 3 | Múltiplos IMEIs | V, identificadores convergem no mesmo UUID e o item some dos elegíveis | Aprovada |
| 4 | Insuficiência local | V, origem sem livre mesmo com duas unidades livres em outro local | Aprovada |
| 5 | Edição incremental | V, inclusão, aumento, redução com origem, remoção e nova inclusão. Troca de UUID mantém o vínculo comum | Aprovada |
| 6 | Consumidores conflitantes | V e O, saída, ajuste negativo, movimento, correção, exclusão, inativação e uso de peça recusados | Aprovada |
| 7 | Reconciliação | V, conferência válida com reserva, rejeição de ausência e incorporação de outras unidades | Aprovada |
| 8 | Cancelamento contra expiração | V, disputa com processadores, uma resolução, um evento SISTEMA e físico preservado | Aprovada |
| 9 | Edição contra expiração | V, item e vínculo vencidos recusados com 409 | Aprovada |
| 10 | Igualdade e espera | U na igualdade exata. V mantém o produto bloqueado além do prazo, impede preparação do consumo e recupera a expiração | Aprovada |
| 11 | Atraso, reinício e duas instâncias | J valida inicialização, intervalo e parada. V recria serviço e pool e disputa o mesmo trabalho pendente | Aprovada |
| 12 | Congelamento | V, filial inativa e empresa bloqueada não liberam, novo login do mesmo vendedor após reativação | Aprovada |
| 13 | Idempotência | V, replay de inclusão após cancelamento e expiração, ator e conteúdo incompatíveis recusados, saldo original do movimento preservado | Aprovada |
| 14 | Rollback | V, falha induzida no evento de auditoria reverte operação humana e técnica. Nova tentativa conclui sem duplicar | Aprovada |
| 15 | Política | U e V, padrão, limites, precedência da filial, perfil, versão, replay e prazo preservado após esvaziar | Aprovada |
| 16 | Isolamento | V, contextos de outra empresa e filial, perfil, proprietário, custo, RLS forçado e permissões técnicas. Suíte transversal de autorização | Aprovada |
| 17 | Migrações | M, upgrade com histórico, três recusas sintéticas e instalação limpa em PostgreSQL 18 | Aprovada |

## Verificações executadas

| Diretório e comando | Resultado |
|---|---|
| backend · `npm.cmd run prisma:generate` e `npm.cmd run prisma:validate` | Aprovadas. Cliente regenerado e schema válido |
| backend · `npm.cmd run lint` e `npm.cmd run typecheck` | Aprovadas. Um aviso preexistente de método sem vínculo em `src/caixa/caixa.service.spec.ts:106` |
| backend · `npm.cmd test` | Aprovada. 613 passaram, 3 ignorados pela configuração existente, 59 arquivos |
| backend · `npm.cmd run test:e2e` | Aprovada. 32 passaram em 4 arquivos |
| backend · `npm.cmd run test:persistence:isolated -- --vendas-migration-proof --test-file=vendas.persistence` | Aprovada. 18 de 18 em Vendas, incluindo a asserção adicional de inativação |
| backend · `npm.cmd run test:persistence:isolated -- --vendas-migration-proof` | Aprovada na execução final isolada. 67 migrations, 558 passaram, 1 ignorado em 24 arquivos, 254,20 s. Inclui Estoque, OS, Vendas, Caixa, RLS e autorização |
| backend · `npm.cmd run build` | Aprovada, incluindo a regeneração do cliente Prisma |
| frontend · `npm.cmd run lint`, `npm.cmd run typecheck` e `npm.cmd run build` | Aprovadas. Next ignorou um lockfile fora do repositório |
| frontend · `npm.cmd test` | Aprovada. 204 de unidade e 386 de interação |
| raiz · `node postman/validate-collection.cjs` | Aprovada. 26 controllers, 119 rotas, 136 requisições, 9 exemplos, 44 variáveis |
| raiz · `git diff --check` | Aprovada, sem erros de espaços em branco |

Na primeira rodada completa, 557 testes passaram e um foi ignorado. Após ampliar os testes, uma rodada com outras verificações simultâneas foi **reprovada** por três timeouts de cinco segundos em Caixa e OS e um deadlock no TRUNCATE de preparação da OS. A rodada final executou a suíte completa sozinha, com os mesmos limites e asserções, sem reproduzir essas falhas. Não foi estabelecida uma causa definitiva para a intermitência. A suíte emitiu aviso de depreciação do pg sobre consultas concorrentes no mesmo cliente. Os bancos, contêineres e volumes de teste foram descartados pelo runner.

**Não executadas** as verificações opcionais de armazenamento externo, os dois casos específicos de Linux e o smoke de navegador condicionado a `KORUS_BROWSER_SMOKE`. Nenhuma suíte foi desabilitada nesta entrega. A validação da collection compara o inventário e os contratos. Os testes de integração HTTP foram executados pelo runner do backend. Não houve implantação ou execução contra dados de produção.

## Arquivos e estado local

- Persistência em `backend/prisma/schema.prisma`, migration acima e cliente em `backend/src/generated/prisma/` com novos modelos `ReservaVenda.ts` e `PoliticaReserva.ts`. A regeneração deslocou um tipo comum antes emitido em `OrdemServico.ts`.
- Em `backend/src/vendas/`, domínio, controller, módulo, serviço, interfaces e repositório Prisma, novo serviço de expiração e testes. Em `backend/src/estoque/`, novo participante de reservas, composição, disponibilidade, serviço e repositórios de saldo e reconciliação. Consultas e proteção em `locais/` e `unidades-fisicas/`. Contratos dos quatro módulos atualizados.
- Em `backend/test/`, prova incremental, casos de Vendas e OS e atualização das listas explícitas de limpeza de 22 suítes que referenciam as tabelas relacionadas.
- Em `frontend/src/features/empresa/`, distribuição, tela e modelo de locais, elegibilidade de estoque, situação de unidade física, peças da OS e fixtures de interação.
- Em `postman/`, collection, dois environments e `COBERTURA.md`. A variável técnica foi incluída vazia em `.env.example`.
- As alterações locais estão fora do índice. Preservados os arquivos preexistentes `frontend/.21st/DESIGN.md`, `frontend/.vercelignore`, `frontend/src/features/session/AUTH-LOGIN-STATUS.md` e `korus-issues.json`. Sem mudanças em `.github/`, migrations antigas e documentos normativos. Sem instalação de dependências, commit, push, PR, merge ou deploy.

### Inventário da alteração

**7 arquivos novos**

- [backend/prisma/migrations/20261213010000_reservas_venda/migration.sql](../../backend/prisma/migrations/20261213010000_reservas_venda/migration.sql)
- [backend/src/estoque/prisma-reservas-venda.ts](../../backend/src/estoque/prisma-reservas-venda.ts)
- [backend/src/generated/prisma/models/PoliticaReserva.ts](../../backend/src/generated/prisma/models/PoliticaReserva.ts)
- [backend/src/generated/prisma/models/ReservaVenda.ts](../../backend/src/generated/prisma/models/ReservaVenda.ts)
- [backend/src/vendas/expirar-vendas.service.spec.ts](../../backend/src/vendas/expirar-vendas.service.spec.ts)
- [backend/src/vendas/expirar-vendas.service.ts](../../backend/src/vendas/expirar-vendas.service.ts)
- [docs/testes/mvp-16-validacao-final.md](../../docs/testes/mvp-16-validacao-final.md)

**75 arquivos versionados modificados**

Em `backend/test/`, os nomes abreviados correspondem a `*.persistence.e2e-spec.ts`, exceto `catalogo-bff.persistence.e2e-spec.mjs` e a prova `.mjs`.

- Em `./`, `.env.example`.
- Em `backend/prisma/`, `schema.prisma`.
- Em `backend/src/estoque/`, `CONTRATOS.md`, `composicao-unidades.ts`, `estoque.repository.ts`, `estoque.service.ts`, `prisma-composicao-unidades.ts`, `prisma-disponibilidade-venda.ts`, `prisma-estoque.repository.ts`, `prisma-reconciliacao.repository.ts`.
- Em `backend/src/generated/prisma/`, `browser.ts`, `client.ts`, `commonInputTypes.ts`, `enums.ts`, `models.ts`.
- Em `backend/src/generated/prisma/internal/`, `class.ts`, `prismaNamespace.ts`, `prismaNamespaceBrowser.ts`.
- Em `backend/src/generated/prisma/models/`, `ChaveVenda.ts`, `Empresa.ts`, `Filial.ts`, `ItemVenda.ts`, `MovimentoEstoque.ts`, `OrdemServico.ts`, `UnidadeFisica.ts`, `Venda.ts`.
- Em `backend/src/locais/`, `CONTRATOS.md`, `prisma-locais.repository.ts`.
- Em `backend/src/unidades-fisicas/`, `CONTRATOS.md`, `prisma-unidades-fisicas.repository.ts`.
- Em `backend/src/vendas/`, `CONTRATOS.md`, `prisma-vendas.repository.ts`, `venda.spec.ts`, `venda.ts`, `vendas.controller.ts`, `vendas.module.ts`, `vendas.repository.ts`, `vendas.service.ts`.
- Em `backend/test/`, `administradores`, `audit`, `auth`, `authorization`, `bootstrap-super-admin`, `caixa`, `catalogo-bff`, `categorias`, `dev-seed`, `empresa-dashboard`, `empresas-administrativas`, `empresas`, `estoque`, `identidades`, `operacionais`, `ordens-servico`, `produtos`, `rls`, `super-admin-dashboard`, `tenant-transactions`, `unidades-fisicas`, `vendas-migration-proof.mjs`, `vendas`.
- Em `frontend/src/features/empresa/estoque/components/`, `estoque.interaction.test.tsx`.
- Em `frontend/src/features/empresa/estoque/model/`, `estoque.ts`.
- Em `frontend/src/features/empresa/locais/components/`, `distribution-table.tsx`, `locais-screen.interaction.test.tsx`, `locais-screen.tsx`.
- Em `frontend/src/features/empresa/locais/model/`, `local.ts`.
- Em `frontend/src/features/empresa/ordens-servico/components/`, `os-parts.interaction.test.tsx`, `os-parts.tsx`, `os-recovery.interaction.test.tsx`.
- Em `frontend/src/features/empresa/produtos/model/`, `unidade-fisica.ts`.
- Em `postman/`, `COBERTURA.md`, `Korus.Environment-Template.postman_environment.json`, `Korus.Local.postman_environment.json`, `Korus.postman_collection.json`.
