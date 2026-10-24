# Korus

Vocabulário de domínio definido durante o levantamento de locais físicos de estoque da issue #62.

## Linguagem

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
