# Vendas da filial · MVP-15 (#84)

A #69 está encerrada. VND-04 do Documento 02 v1.7 permite iniciar sem CPF e exige CPF válido na conclusão. VND-01 define sete estados e trata reserva como vínculo do item. A #84 e o recorte #111 adiam o consolidado administrativo de VND-08/09. A seleção do caixa usa a consulta existente `GET /empresas/:empresaId/filiais/:filialId/caixas?estado=ABERTO`.

## HTTP

Base `/empresas/:empresaId/filiais/:filialId/vendas`. Sessão opaca, guards de empresa, filial e perfil, Origin nas mutações e nos POSTs de consulta. Respostas de vendas (sucesso e erro) com `Cache-Control: no-store`. Administrador e operacional consultam a filial ativa. O operacional só altera o próprio carrinho. O administrador pode vincular cliente a carrinho de outro vendedor. Super Admin recebe 403.

| Operação | Entrada | Resposta |
|---|---|---|
| POST na base | JSON com `caixaId`, `chaveIdempotencia` | 201 com `{ venda, repetida }` |
| GET na base | `estado`, `inicio`, `fim`, `clienteId`, `vendedorId`, paginação | 200 com página de cabeçalhos, criação e UUID em ordem decrescente |
| GET `/:vendaId` | UUID | 200 com cabeçalho, `cliente` e `itens` |
| PUT `/:vendaId/cliente` | JSON com `cpf`, `nome?`, `telefone?`, `versaoEsperada`, `chaveIdempotencia` | 200 com `{ venda, repetida }` |
| POST `/clientes/busca` | JSON com `cpf` | 200 com `{ cliente }`, nulo quando ausente |
| GET `/:vendaId/historico` | paginação | 200 com eventos em ordem crescente de versão |

- IDs e chaves são UUIDs. Versão inteira positiva, inicial 1. A abertura registra vendedor da sessão, estado `EM_ANDAMENTO`, caixa aberto, `clienteId` e `expiraEm` inicialmente nulos. O resultado de comando expõe `id`, `vendedorId`, `caixaId`, `clienteId`, `estado`, `versao`, `criadaEm`, `expiraEm`, reconstituído no replay a partir do snapshot mínimo persistido em `chaves_vendas` (`estado`, `versao`, `cliente_id`, `expira_em`) sem depender do estado posterior da venda e sempre revalidando a autorização vigente. O cabeçalho de leitura acrescenta `concluidaEm`. Datas de resposta ISO 8601.
- CPF com 11 dígitos ou máscara convencional, validado pelos dois verificadores. Nome até 120 caracteres após aparar. Telefone com DDD, 10 ou 11 dígitos, admite espaços, parênteses, ponto e hífen. O cadastro pertence à empresa (`UNIQUE (empresa_id, cpf)`). Nome e telefone são opcionais no primeiro cadastro. Em vínculos subsequentes do mesmo CPF na empresa, `nome` e `telefone` informados completam **exclusivamente** campos que ainda estejam nulos: valores já existentes nunca são sobrescritos, campos omitidos ou nulos nunca apagam dados existentes e CPF/empresa não são editáveis (a atualização cadastral de dados existentes pertencerá a caso de uso próprio futuro de gestão de clientes). Na auditoria de `VINCULAR_CLIENTE`, registram-se apenas IDs e os indicadores booleanos `clienteCriado`, `nomeAlterado` e `telefoneAlterado`, sem CPF, nome ou telefone. A OS mantém dados do atendimento e compartilha o validador de CPF. Cliente público inclui ID, nome e apenas os dois últimos dígitos de CPF e telefone mascarados. Para filtrar por CPF, obtenha o ID por POST e use `clienteId`.
- Páginas `{ itens, total, pagina, limite }` com `pagina` de 1 a 100000 e `limite` de 1 a 100, padrões 1 e 20. Período inclusivo de criação em dias UTC no formato `AAAA-MM-DD`. Histórico projeta `acao`, `versao`, `atorUsuarioId`, `ocorridoEm` do registro imutável de comandos, sem chaves ou hashes. A #85 deve manter a linha do tempo para eventos automáticos.
- Carrinhos nascem com `itens: []`. A projeção preparada usa `id`, `produtoId`, `localId`, `controleEstoque`, `nomeProduto`, `quantidade`, `precoUnitario`, `unidadesIds` e, exclusivamente para administrador, `precoCusto` ou nulo. Preços decimais em strings com duas casas e HALF_UP. A #85 captura nome e preço ao reservar. A #87 consolida o histórico e captura o custo opcional ao concluir. Escrita de itens requer a integração de reservas.
- Envelope de erro `{ statusCode, code, message, requestId }`. Entrada inválida ou campo extra 400, sessão inválida 401, acesso negado 403, venda ausente no escopo 404, caixa ausente ou fechado, versão, estado ou chave incompatível 409, falha interna 500. O backend registra a rota parametrizada. Configurar proxies e consumidores para omitir query strings de IMEI, corpos, cookies e respostas nos logs.

## Consultas do PDV

Na mesma base de filial, substituir `vendas` pelo recurso da tabela. Usar GET com `paraVenda=true`. Omissão ou `false` mantém o contrato administrativo. Os filtros novos `codigoBarras` e `imei` exigem o modo de venda. Paginação como acima, após a seleção de elegíveis.

| Recurso | Filtros adicionais | Campos por item |
|---|---|---|
| `produtos` | `busca` por trecho literal do nome sem distinguir caixa, `codigoBarras` exato, preservando zeros | id, nome, controleEstoque, codigoBarras, precoVenda |
| `unidades-fisicas` | `produtoId`, `imei` exato validado pelo catálogo | id, produtoId, localAtualId, imeis |
| `locais/saldos` | `produtoId`, `localId` | produtoId, localId, produto, local, quantidade física, disponivel, reservado |
| `estoque/saldos` | `produtoId`, `localId`, `classificacao` | produtoId, produto (id, nome, codigoBarras), classificacao, fisico, disponivel, reservado, emTransito, atualizadoEm nulo, localId e local quando filtrado por local |

Em produtos, categoria e condição são filtros administrativos. Ordenação por nome e ID, por UUID nas unidades e por nome, produto e local nos saldos locais. Somente produtos vigentes com saldo livre próprio na loja e local ativo. O filtro de unidades aplica RC-01, confere localização e classificação. UUID identifica a unidade com zero ou vários IMEIs. A consulta de disponibilidade usa o físico consistente com o agregado livre. Enquanto falta atribuição de reserva por local, qualquer reservado agregado exclui o produto da seleção. Os resultados elegíveis têm reservado zero e excluem trânsito. A #85 deve deduzir as reservas ativas por local e unidade, mantendo físico = disponível + reservado e observando o mesmo bloqueio nas saídas, ajustes, movimentos, reconciliação e uso de peças.

## Transações e evolução

`AppModule → VendasModule → AuthorizationModule / AuditModule`. O adaptador Prisma compõe `PrismaCaixaTransaction.bloquearCaixaAberto` e a auditoria com a mesma conexão do executor autorizado. Leituras usam snapshot consistente. A autorização é revalidada inclusive na repetição. A chave por empresa serializa tentativas por advisory lock transacional. O hash inclui comando normalizado, chave e conteúdo. O resultado é reconstituído com versão e vínculo originais antes de comparar a versão corrente. O histórico depende da preservação desses registros. A auditoria operacional acompanha a transação e falhas revertem todos os efeitos.

Ordem de locks utilizada após autorização e chave de venda:

- Abertura bloqueia a linha de caixa pela função compartilhada com fechamento e insere a venda. O fechamento usa a chave de caixa antes da mesma linha e dispensa lock de venda.
- Vínculo bloqueia a venda, verifica propriedade e versão e disputa a chave única do cliente por empresa e CPF. Cada comando registra resultado e auditoria antes do commit.
- A #85 deve ordenar chaves antes da venda, produtos por UUID, locais e saldos conforme estoque e UUIDs de unidades em ordem canônica. Revisar a ordem conjunta com OS e movimentos locais antes de ampliar os locks. A #87 precisa serializar venda e caixa com o fechamento, adaptar o ledger para pagamento e estorno por venda, chaves filhas para vários movimentos, apuração de sinal e esperado eletrônico negativo. Ajustes e aprovações pertencem à #86. Cancelamento pós-conclusão e devoluções à #88. PDV e histórico visual pertencem às #89 e #91.

## PostgreSQL 18 e DC-05

A migration `20261212020000_vendas` acrescenta seis tabelas com RLS forçado. Custos têm policy exclusiva de administrador. O runtime só insere clientes, comandos e campos de abertura, atualiza vínculo/versão da venda e completa exclusivamente campos nulos (`nome`, `telefone`) em `clientes` sob trigger e privilégio de coluna. As novas unicidades em usuários e unidades físicas e os índices em vendas e produtos exigem locks de DDL e leitura das tabelas na implantação. Dimensionar a janela conforme o volume.

O bootstrap de volumes novos (`docker/postgres/init/10-korus-roles.sh`) provisiona o papel `korus_vendas_expiracao`. Em banco/cluster preexistente (desenvolvimento local com volume Docker já inicializado, homologação ou produção), provisionar o papel de forma idempotente **antes** de `prisma migrate deploy` / `prisma migrate dev` com credencial administrativa do cluster (`POSTGRES_USER`), pois `korus_migrator` permanece com `NOCREATEROLE`, usando `docker/postgres/provision-vendas-expiracao-role.sql` sem atribuir o papel a `korus_runtime` nem a `korus_migrator`:

Conferir previamente o contêiner, o volume, a porta publicada, o banco e o usuário efetivo. Os valores de inicialização do Docker e as credenciais persistidas no volume têm ciclos de atualização distintos. Em desenvolvimento, um acesso administrativo local já permitido pelas regras vigentes pode ser utilizado após confirmar a identidade do cluster. A conta de aplicação e o migrador conservam seus atributos restritos. Para uma tentativa já registrada como malsucedida, preservar backup completo e comprovar a restauração antes de regularizar o histórico. A decisão de usar `migrate resolve --rolled-back` exige comprovação de rollback integral ou reversão aprovada dos efeitos parciais, seguida de ensaio sobre a restauração do banco afetado.

```bash
# Banco principal preexistente (desenvolvimento local)
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < docker/postgres/provision-vendas-expiracao-role.sql

# Quando usar prisma migrate dev com shadow database preexistente
docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "${KORUS_SHADOW_DB:-korus_shadow}"' < docker/postgres/provision-vendas-expiracao-role.sql
```

A capacidade técnica aceita apenas uma tupla conhecida de empresa, filial e venda. Na transação do papel dedicado, `korus_validar_venda_expiracao(empresa, filial, venda)` estabelece contexto local e retorna booleano. A policy limita a leitura ao ID informado, em andamento ou aguardando aprovação, com empresa e filial ativas sob locks compartilhados. A função auxiliar confere a tupla em dados persistidos. O resultado valida o escopo, sem atestar vencimento. A função dispensa sessão humana e o papel carece de permissão para mutações. A #85 fornecerá a fonte confiável de trabalho, credencial dedicada, rotina periódica, revalidação de prazo sob lock, grants específicos das reservas e auditoria SISTEMA atômica com liberação única. A validação atual é somente leitura.

Em `backend/`, `npm run test:persistence:isolated -- --vendas-migration-proof` testa o upgrade no shadow com histórico confirmado e a instalação limpa em banco separado. O runner cria login técnico temporário no cluster descartável e a suíte confere o isolamento com SET ROLE.
