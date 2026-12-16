# Motor de estoque e movimentações — Issue #54

O [contrato do PDV](../vendas/CONTRATOS.md#consultas-do-pdv) detalha a projeção de `GET /estoque/saldos?paraVenda=true` das #84 e #85 com físico, disponível e reservado. A consulta padrão preserva os filtros e campos abaixo.

Autenticação usa a sessão existente; mutações mantêm a proteção de Origin.
Rotas-base: `/empresas/:empresaId/filiais/:filialId/estoque`. Erros seguem
`{ statusCode, code, message, requestId }`.

## Operações HTTP

- `GET /saldos`: lista paginada de saldos existentes na filial autorizada.
  Filtros: `produtoId`, `classificacao`, `pagina` (padrão 1, máximo 100000) e
  `limite` (padrão 20, máximo 100). Resposta:
  `{ itens, total, pagina, limite }`, ordenada por produto e classificação.
  Cada item contém `produto: { id, nome, codigoBarras }`.
- `GET /saldos/:produtoId`: retorna as duas classificações do produto, com
  zeros quando ainda não existe saldo. Produto inexistente, excluído
  logicamente ou de outra filial/tenant retorna 404.
- `GET /movimentos`: histórico paginado e imutável da filial. Filtros:
  `produtoId`, `tipo` (`ENTRADA`/`SAIDA`/`AJUSTE`), `classificacao`, `pagina`
  e `limite`. Resposta `{ itens, total, pagina, limite }`, ordenada por
  `ocorridoEm` e `id` decrescentes. O histórico continua consultável após a
  exclusão lógica do produto. Cada item inclui `responsavel`, com o nome atual
  do autor, e mantém `atorUsuarioId` para rastreabilidade. A tabela e o detalhe
  exibem o nome; quando o autor não pertence mais à empresa, exibem
  “Responsável indisponível”.
- `POST /movimentos`: registra entrada, saída ou ajuste. Retorna 201 com
  `{ movimento, saldo, repetido }`.

A migration `20261104010000_nome_responsavel_movimento_estoque` adiciona uma
projeção restrita ao movimento da empresa e filial autorizadas, seguindo o
padrão de Locais. Não amplia SELECT em usuários. Os nomes são consultados em
lote para a página, na mesma transação e conexão do histórico protegido por RLS.
Aplique as migrations antes de iniciar a versão atualizada do backend.

Campos do comando:

```json
{
  "tipo": "ENTRADA",
  "produtoId": "uuid",
  "localId": "uuid-do-local-fisico",
  "classificacao": "PROPRIO_LOJA",
  "quantidade": 2,
  "custoUnitario": "1500.00",
  "origem": "Compra - NF 123",
  "observacao": "Lote inicial",
  "chaveIdempotencia": "uuid"
}
```

Regras de validação:

- `tipo`: `ENTRADA`, `SAIDA` ou `AJUSTE`.
- `classificacao`: `PROPRIO_LOJA` ou `PROPRIO_TERCEIRO`. Bem de cliente em
  custódia não pertence ao estoque e é rejeitado.
- Adendo #62: `localId` é obrigatório para `PROPRIO_LOJA`, inclusive ajustes, e não se aplica a `PROPRIO_TERCEIRO`. É distinto dos textos `origem`/`destino`. O local deve pertencer à filial autorizada e estar ativo. Comandos por quantidade exigem produto `QUANTIDADE`; produtos `UNIDADES` aguardam composição segura da #55.
- `quantidade`: inteiro positivo até `2147483647`.
- `ENTRADA`: exige `origem`, aceita custo opcional e não aceita `destino`.
- `SAIDA`: exige `destino`, não aceita `origem` nem custo.
- `AJUSTE`: exige `sentido` (`AUMENTO`/`REDUCAO`) e `justificativa`; origem,
  destino, observação e custo (somente no aumento) são opcionais.
- `custoUnitario`: string decimal com até duas casas e máximo
  `999999999.99`; o banco usa `NUMERIC(11,2)`. O custo não altera o
  `precoCusto` do produto.
- Textos: `origem`/`destino` até 200 caracteres; `justificativa` até 500;
  `observacao` até 1000. Quando informados, precisam ser não vazios.
- `chaveIdempotencia`: UUID obrigatório. Todos os UUIDs do comando são
  canonicalizados em minúsculas antes do hash, dos locks, das consultas e da
  persistência; representações equivalentes com casing diferente têm a mesma
  identidade.
- Campos desconhecidos são rejeitados.

A #62 inclui `localId` no conteúdo idempotente, persiste a referência no movimento e altera saldo do local e saldo agregado na mesma transação. O registro técnico de chaves impede reutilização também entre movimentos gerais e entre locais. Histórico anterior continua com local nulo. Consulte [Locais](../locais/CONTRATOS.md) para cadastro, migração e movimentações entre locais.

## Idempotência

A chave é única por empresa. O conteúdo é normalizado e recebe SHA-256 com
filial, tipo, sentido, produto, classificação, quantidade, custo, origem,
destino, justificativa, observação e operação vinculada.

- Mesma chave + mesmo conteúdo + mesmo ator: retorna 201 com o movimento
  original, `repetido: true`, sem novo saldo, movimento ou auditoria. O saldo
  retornado é o snapshot do movimento original; `reservado` e `emTransito`
  são capturados pelo banco na inclusão. Em movimentos anteriores à #85 sem
  captura, ambos retornam `null` no replay.
- Mesma chave + conteúdo diferente ou outro ator: 409, sem alterações.
- A transação é revertida por inteiro em falha de saldo, movimento ou
  auditoria; a mesma chave pode ser reutilizada em nova tentativa.
- A serialização da mesma chave usa `pg_advisory_xact_lock`; a restrição
  `UNIQUE (empresa_id, chave_idempotencia)` é a defesa adicional.

## Autorização e persistência

Administrador opera na filial ativa selecionada; operacional fica restrito à
filial vinculada. Super Admin não acessa dados operacionais. Filial inativa é
rejeitada. Empresa e filial autoritativas vêm do contexto autenticado; a URL
serve apenas para roteamento e validação. RLS e autorização são revalidadas na
mesma transação/conexão.

Ordem de bloqueios: chave idempotente → produto → saldo → movimento. O produto
é bloqueado com `FOR UPDATE` e precisa estar ativo (não excluído) na mesma
empresa/filial. O saldo é criado com `ON CONFLICT DO NOTHING`, lido com
`FOR UPDATE`, validado e atualizado. O saldo nunca fica negativo: aplicação e
`CHECK` reforçam a invariante.

`disponivel` é o saldo pronto para movimentação; `reservado` e `emTransito`
são independentes. Para `PROPRIO_LOJA`, a soma física local é o disponível
mais o reservado. `GET /saldos` traz `fisico`. Reserva não produz movimento de
baixa. Em locais o disponível exclui a soma das reservas ativas da origem. `PROPRIO_LOJA` e `PROPRIO_TERCEIRO` são
saldos independentes.

Movimento, saldo e auditoria usam a mesma `TransactionClient`; o evento
`MOVIMENTO_ESTOQUE` registra ator, empresa, filial, antes/depois do saldo e os
dados operacionais do movimento. As tabelas têm RLS habilitada e forçada. O
runtime recebe `SELECT, INSERT, UPDATE` em `saldos_estoque` e somente
`SELECT, INSERT` em `movimentos_estoque`; movimento não é editável nem
excluível.

## Contrato interno para a Issue #55

`EstoqueService.registrarNaTransacao(tx, context, input)` é o participante
transacional. Ele não abre nem confirma transação: recebe a porta
`EstoqueTransaction` já vinculada ao cliente da transação do chamador.

`PrismaEstoqueTransaction` é exportado pela infraestrutura e recebe o
`Prisma.TransactionClient` existente, empresa/filial/usuário do contexto e a
fábrica de auditoria. `EstoqueModule` exporta `EstoqueService`. Domínio e
aplicação não importam o adaptador Prisma.

A S3-05 deve compor esse participante com o de unidades na mesma transação,
sem abrir transação aninhada. A ordem global executada pelo motor é: chave
idempotente → produto → saldo → movimento. A S3-05 pode criar as unidades
depois do participante de estoque, na mesma transação; se precisar criá-las
antes, deve adquirir a chave idempotente e o produto antes para não inverter a
ordem de bloqueios.

Quando o participante retornar `repetido: true`, a composição deve reutilizar
os efeitos da execução original e não pode criar novas unidades físicas, IMEIs,
auditorias ou qualquer outro efeito complementar. A chave de idempotência deve
governar a operação composta inteira.

`EstoqueService.consultarSaldosNaTransacao(tx, context, produtoId)` está
disponível pela porta `consultarSaldo` para verificações de exclusão lógica de
produto na S3-05. Esta issue não implementa o bloqueio de exclusão de produto
com saldo positivo nem a integração de unidades físicas; isso pertence à #55.

## Fora do escopo

Vendas, reservas, conclusão/cancelamento de venda, transferências entre
filiais, trânsito, integração de unidades físicas/IMEI (#55), estados de
unidade, devoluções e relatórios/exportações. `operacaoVinculadaId` é apenas
um UUID opcional reservado para operações futuras; não há FK nem validação de
existência.

## Verificações

`npm run test:persistence:isolated` aplica as migrations em PostgreSQL
descartável e executa a suíte `test/estoque.persistence.e2e-spec.ts`, que cobre
entrada/saída/ajuste, saldo negativo, classificação separada, idempotência,
concorrência, rollback, RLS, filial inativa, perfis, restrições e histórico.

## Integração #55

A composição individualizada e RC-01 substituem a restrição provisória da #62 por validação de seleção explícita, composição e reconciliação. Consulte [Integração e reconciliação](RECONCILIACAO.md) para comandos, resposta, idempotência e garantias. Produtos UNIDADES continuam recusando comandos somente por quantidade.

## Consultas gerais por local — #57

`GET /saldos` e `GET /movimentos` aceitam também `localId` (UUID).
O filtro é aplicado no backend antes da contagem e da paginação, dentro da
transação autorizada existente. Local de outro escopo não retorna dados.

Sem `localId`, saldos mantêm o contrato agregado por produto/classificação.
Com `localId`, retornam o saldo próprio na loja daquele local, acrescentando
`localId` e `local` (descrição atual); `disponivel` representa a quantidade
nesse local, `reservado`/`emTransito` permanecem zero e `atualizadoEm` é nulo
porque a tabela de saldos por local não possui timestamp. A combinação com
`PROPRIO_TERCEIRO` retorna página vazia, pois terceiros não usam local interno.

O histórico acrescenta `local: string | null`, resolvido pela descrição atual,
inclusive para locais inativos. Movimentos legados mantêm `localId`/`local`
nulos; a interface apresenta “Local não registrado” para estoque na loja.

Interface: `/app/estoque`, no EmpresaShell, com consultas, distribuição por
local, filtros/paginação em URL e entrada/saída/ajuste com confirmação explícita.
O BFF `/api/empresa/estoque/[...path]` expõe somente consultas de saldos,
movimentos e diagnóstico RC-01, além da criação de movimentos. Deriva empresa
da sessão, encaminha cookie no servidor, valida Origin nas mutações e usa
`no-store`. A confirmação RC-01 continua no contrato da #55 e não é exposta
por esse BFF. A seleção individualizada usa a API real de unidades existente.

Tentativas de resultado incerto conservam a chave por conteúdo/filial durante
a permanência na tela; alterar conteúdo gera outra chave. Recarregar ou sair
da tela encerra esse estado local. Cadastro de identidades e reconciliação não
são presumidos nem executados pelos formulários de movimentação.

## MVP-10 — privacidade no histórico

`GET /movimentos` minimiza dados pessoais incidentais e segredos reconhecíveis
nas justificativas e observações projetadas. O movimento de negócio original
permanece intacto; ator, valores, custos e campos operacionais autorizados seguem
o contrato vigente. A auditoria transacional usa projeções e redação adicionais.
Não há exportação ou SELECT genérico de auditoria. Padrões de texto são defesa
adicional, sem garantia absoluta de detectar dados pessoais arbitrários.


## Participante de vendas (#85)

`PrismaReservasVenda` recebe a conexão da operação autorizada e compõe
`PrismaEstoqueTransaction`. O lock do produto serializa a reserva com saídas,
ajustes, consumo da OS, movimentações, correções e RC-01. A retirada é limitada
ao livre na origem e no agregado. Unidades exigem UUID conferido, presente no
local e livre ou já vinculado ao mesmo item na edição.

O trigger de reserva transfere a diferença entre disponível e reservado.
A composição usa o total físico e a conferência inclui reservas e UUIDs na base
de concorrência. A conferência mantém os vínculos e rejeita remoção ou
realocação de unidades comprometidas. A preparação de consumo exige cobertura
integral e vigência após locks. Baixa definitiva fica a cargo da #87.
Ver [contratos de Vendas](../vendas/CONTRATOS.md).

## Consumo na conclusão de venda · MVP-18 (#87)

O participante `PrismaReservasVenda` usa a conexão autorizada da venda. O produto deve permanecer elegível, o local ativo, o saldo reservado lastreado nas reservas e o físico reconciliado. Para UNIDADES são obrigatórias a coerência RC-01, a conferência e a posição na origem de cada UUID reservado. O consumo conserva o cadastro e os IMEIs, deixando classificação e local atuais nulos.

A transição ATIVA → CONSUMIDA preserva a quantidade histórica e reduz reservado agregado e físico local na própria função de saldo. Disponível agregado e trânsito permanecem iguais. Liberação e expiração devolvem ao disponível sem saída física. Não se chama a saída comum sobre o disponível. Cada item consumido gera uma única SAIDA/REDUCAO em PROPRIO_LOJA com `vendaId`, `itemVendaId`, origem física, UUIDs e chave derivada do comando. A exceção de saldo disponível inalterado é restrita a esse vínculo. A baixa, a venda, o caixa e a auditoria confirmam ou revertem juntos. A expiração recuperável permanece em outra transação.

## Reposição do pós-venda · MVP-19 (#88)

A entrada de venda tem origem em [Vendas](../vendas/CONTRATOS.md). O contrato interno `reporVendaNaTransacao` reutiliza validação de composição, lançamento e auditoria do motor na transação autorizada do administrador. Para produtos quantitativos, o PostgreSQL aplica o crédito físico local e o disponível agregado na inserção efetiva da entrada, mantém o reservado e garante rollback conjunto. Uma inserção ignorada por conflito não credita saldo. O banco rejeita alterações diretas do saldo do mesmo produto na transação da reposição. O HTTP de movimentações manuais não admite o campo interno `inspecaoVendaId`.

| Resultado | Local | Efeito sobre o saldo |
|---|---|---|
| PENDENTE_INSPECAO | Ausente | Nenhum. A quantidade pendente equivale à recebida menos a soma das resoluções. |
| NAO_APTO_REVENDA | Ausente | Nenhum. Registre condição e destinação. |
| APTO_REVENDA | Ativo, selecionado explicitamente | ENTRADA em PROPRIO_LOJA aumenta físico local e disponível agregado. Reservado, trânsito e terceiros permanecem iguais. |

Em produtos individualizados, há uma linha por UUID devolvido. A entrada traz somente o UUID original e preserva os IMEIs. A coluna única `inspecao_venda_id` e `operacao_vinculada_id` identificam a mesma inspeção, que aponta para a linha e a operação de origem. A inspeção imediata e a posterior usam o mesmo vínculo. O commit confere ator, produto, quantidade, unidade, local, movimento e auditoria.

O coordenador ordena as chaves filhas e pré-bloqueia todos os produtos por UUID, destinos por local e produto, saldos agregados por produto e unidades por UUID antes do caixa. Reusa o lock de local da inativação. O SQL direto bloqueia a venda e os produtos vendidos em ordem de UUID antes do caixa. Se o destino ou a linha de saldo necessária à reposição quantitativa estiver ocupada, o SQL retorna `55P03` para rollback e nova tentativa da transação completa. O produto é bloqueado inclusive ao criar uma pendência. A exclusão lógica verifica a pendência no adaptador e no banco. Produto já excluído aceita retorno pendente ou inapto. A tentativa de creditar estoque falha com 409 e reverte o comando inteiro.

O motor rejeita referências de venda da empresa e filial da movimentação em movimentos manuais. A guarda privilegiada valida esse contexto antes da consulta. Referências externas e inexistentes têm o mesmo tratamento. Antes do aumento ou posicionamento, inclusive RC-01, cada consumo de unidade exige inspeção apta para a mesma venda, item e UUID. Triggers protegem a composição e os movimentos mesmo em escrita direta. Uma nova venda gera um novo consumo e invalida o uso da conferência anterior para esse ciclo. Para QUANTIDADE não há identidade unitária. Ajustes quantitativos legítimos continuam disponíveis, com seus próprios motivos e auditoria. A regra da OS permanece independente.
