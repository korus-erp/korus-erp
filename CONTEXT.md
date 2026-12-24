# Korus

Vocabulário de domínio definido nos levantamentos de estoque da issue #62, de ordens de serviço da issue #75, de white-label da issue #102 e de Clientes da issue #139.

## Linguagem

**Tema publicado**:
Identidade visual vigente da empresa após publicação pelo Super Admin. É comum às filiais da empresa e usada nas superfícies autorizadas previstas.
_Evitar_: rascunho, prévia, tema por filial.

**Marca padrão Korus**:
Identidade usada no login, no ambiente Super Admin e em superfícies sem tema válido aplicável. Se um tema válido omite um ativo opcional, usa-se o equivalente Korus para esse ativo. Se falha o carregamento de um ativo publicado usado pela superfície, a superfície usa a identidade Korus integralmente.

**Cadastro de cliente**:
Registro de uma pessoa física ou jurídica, identificada por CPF ou CNPJ dentro da empresa e compartilhada pelas suas filiais. Pode conter um endereço cadastral com bairro.

**Cliente identificado na venda**:
**Cadastro de cliente** vinculado opcionalmente à venda por CPF ou CNPJ válido. A ausência desse vínculo nunca impede a conclusão da venda. Nome ou razão social e telefone são informações opcionais.
_Evitar_: cliente obrigatório na venda, CPF obrigatório na conclusão, cliente fictício para venda sem identificação.

**Documento de identificação do cliente na venda**:
CPF ou CNPJ informado no mesmo campo; quando presente, deve ser válido e identificado de forma única dentro da empresa. CNPJ pode ser alfanumérico.
_Evitar_: confundir a identificação opcional da venda com a identificação exigida na ordem de serviço.

**Identificação no comprovante de venda**:
Nome ou razão social, quando informado, e documento do **cliente identificado na venda**, fixados na conclusão para os comprovantes das novas vendas.

**Modo de controle de estoque**:
Escolha explícita e imutável do produto nesta entrega: por quantidade (`QUANTIDADE`) ou por unidades físicas individualizadas (`UNIDADES`). Ter o modo por unidades não comprova que suas unidades já foram reconciliadas com o estoque atual.

**Local físico de estoque**:
Posição identificável dentro de uma única filial, como depósito, balcão ou prateleira. Os locais são independentes, sem hierarquia entre eles.
_Evitar_: filial, classificação de estoque.

**Saldo por local**:
Quantidade de um produto em um local físico de estoque da filial. Um mesmo produto pode ter quantidades distribuídas entre vários locais.

**Movimentação entre locais**:
Deslocamento de uma quantidade de produto entre dois locais físicos da mesma filial, preservando a quantidade total nessa filial.
_Evitar_: transferência entre filiais.

**Não alocado**:
Local físico convencional de uma filial que representa estoque próprio na loja cuja posição interna ainda não foi identificada.
_Evitar_: estoque em terceiros, estoque em trânsito.

**Código do local**:
Identificação imutável de um local físico, única dentro da filial e distinta de sua descrição legível.

**Descrição do local**:
Nome legível e editável de um local físico, sem exigência de unicidade. Não substitui o código como identificação do local.

**Reconciliação de estoque individualizado**:
Conferência explícita das quantidades de estoque e das unidades físicas identificadas para resolver divergências sem presumir unidades ou vínculos.

**Estoque atual de unidades físicas**:
Conjunto de unidades explicitamente identificadas como integrantes do estoque presente. Uma unidade registrada historicamente pode não integrar esse conjunto, sem perder sua identidade.

**Unidade não encontrada na conferência**:
Unidade física cadastrada que não foi encontrada na contagem confirmada e não integra o estoque atual. Sua ausência não determina, por si, venda, perda, trânsito ou presença em terceiros.

**Movimentação corretiva entre locais**:
Nova movimentação que corrige um deslocamento registrado por engano, com justificativa e referência ao movimento original, preservando ambos no histórico.

### Ordens de serviço

**Taxa de diagnóstico**:
Valor exato expressamente autorizado pelo cliente antes da avaliação do aparelho, cobrável somente quando houver recusa do orçamento.

**Retirada com saldo pendente**:
Entrega do aparelho autorizada excepcionalmente pelo Administrador, com justificativa, preservando o valor devido pelo cliente.
_Evitar_: quitação, perdão da dívida.

**Estorno de recebimento de OS**:
Compensação parcial ou total de um pagamento da ordem de serviço, preservando o recebimento original e seu histórico.
_Evitar_: estorno de peça, exclusão do pagamento.

**Prazo individual de garantia**:
Quantidade de dias corridos definida para a garantia de uma ordem de serviço, contada da entrega efetiva do aparelho ao cliente.

**Dispensa da taxa de diagnóstico**:
Decisão da loja de deixar de exigir a **Taxa de diagnóstico**, assumindo o custo da avaliação. Quando há valor recebido a devolver, sua devolução é registrada separadamente pelo **Estorno de recebimento de OS**.

**Solicitação de atendimento em garantia**:
Pedido de análise de um aparelho após reparo anterior, registrado em nova ordem de serviço vinculada à original. Seu registro não representa reconhecimento de cobertura nem autorização automática de reparo gratuito.

**Retificação de recebimento de OS**:
Correção vinculada a um recebimento registrado por engano, preservando o lançamento original. Não representa devolução de dinheiro ao cliente.
_Evitar_: devolução efetiva.

**Devolução pendente de OS**:
Valor recebido que a loja deve restituir ao cliente e cuja devolução efetiva ainda não foi confirmada.

**Redução comercial do reparo**:
Redução justificada do preço devido pelo cliente, preservando os serviços e as condições de garantia acordados. Não representa, por si, devolução de pagamento.
