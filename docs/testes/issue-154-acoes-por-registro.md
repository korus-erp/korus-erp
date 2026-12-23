# Issue 154 — Ações por registro

A migração parte de `developer` em `7645f63`. O piloto de Clientes da #139 chegou a essa base pelo [PR #150](https://github.com/korus-erp/korus-erp/pull/150). A [issue #154](https://github.com/korus-erp/korus-erp/issues/154) define o padrão adotado nos grids abaixo.

## Inventário e revisão no navegador

A conferência usou os componentes reais do frontend no Microsoft Edge, com respostas sintéticas em um servidor local. Em cada cenário foram verificados a posição dos controles, o alvo de pelo menos 44 px, a navegação por `Tab` e o foco visível. Nas tabelas foi conferido o alinhamento da última coluna **Ações**. Nos menus foram conferidos o acionamento com `Enter`, a navegação por seta e o retorno de foco com `Esc`. Os fluxos de negócio foram exercitados pelos testes de interação com respostas controladas.

As 48 medições foram aprovadas, com 24 cenários em cada tamanho. As ações diretas mediam 44 px de altura e os cenários ficaram dentro da largura da área de visualização.

A revisão visual complementar comparou borda, fundo, cor do texto, raio, preenchimento, sublinhado e indicador de foco com a ação direta de Clientes. Foram aprovadas 12 comparações no Edge, em 1440×1000 e 390×850, com dados sintéticos. A revisão cobriu Empresas, Ordens de Serviço, Histórico de Vendas, Usuários e as duas apresentações de **Movimentar** nos grids de saldos por local. As ações diretas usam a aparência secundária do Design System e mantêm a semântica de link quando navegam.

| Ambiente e superfície | Ação direta | Menu e condições | Desktop 1440×1000 | Mobile 390×850 |
| --- | --- | --- | --- | --- |
| Empresa · Clientes | Editar na filial. Ver detalhes em Todas as filiais. | Na filial, Ver detalhes e Usar cliente no PDV quando Vendas e Caixa está habilitado. | Aprovada | Aprovada |
| Empresa · Categorias | Editar categoria | A coluna aparece quando o perfil pode gerenciar. A edição respeita o estado de gravação da tela. | Aprovada | Aprovada |
| Empresa · Produtos | Editar | Unidades para produtos com controle individual. Excluir ao fim, com confirmação e feedback da API. | Aprovada | Aprovada |
| Empresa · Usuários operacionais | Consultar | Solicitar convite para conta pendente, ou Bloquear/Desbloquear conforme o estado, com permissão de escrita na filial ativa do registro. A consulta consolidada fica direta. | Aprovada | Aprovada |
| Empresa · Cadastro de locais | Editar | Inativar/Reativar com confirmação para administrador, em local não protegido. A situação e os avisos de proteção e leitura aparecem junto aos dados do local. | Aprovada | Aprovada |
| Empresa · Saldos por local | Movimentar | O destino existente é apresentado como link quando navega. A ação da própria tela usa botão e respeita saldo, disponibilidade e contexto. | Aprovada | Aprovada |
| Empresa · Histórico entre locais | Detalhes | Corrigir movimentação usa o fluxo de revisão existente. Respeita processamento e a indisponibilidade para controle por unidades. | Aprovada | Aprovada |
| Empresa · Histórico de estoque | Detalhes | Abre a consulta da movimentação. | Aprovada | Aprovada |
| Empresa · Caixas da filial | Consultar | Disponível para administrador. Preserva o estado Em consulta e o bloqueio durante operação. | Aprovada | Aprovada |
| Empresa · Histórico de vendas | Detalhes | Link com filial e retorno ao histórico. | Aprovada | Aprovada |
| Empresa · Carrinho do PDV | Editar. Remover durante a recuperação da remoção pendente daquele item. | Remover ao fim no fluxo normal. Mantém bloqueios de edição, processamento e recuperação de operação. | Aprovada | Aprovada |
| Empresa · Produtos encontrados no diálogo do PDV | Selecionar | Disponível conforme processamento da busca e seleção. | Aprovada | Aprovada |
| Empresa · Composição de pagamentos no PDV | Revisar | Remover o lançamento. Ambas as ações respeitam o bloqueio do atendimento. | Aprovada | Aprovada |
| Empresa · Fila de aprovação no diálogo do PDV | Ver solicitação | Preserva os estados de decisão, revisão e confirmação no detalhe. | Aprovada | Aprovada |
| Empresa · Histórico de pós-venda | Ver comprovante | Inspecionar itens pendentes quando autorizado e houver saldo de inspeção. O comprovante de cada operação fica na ficha da própria operação. | Aprovada | Aprovada |
| Empresa · Ordens de serviço | Ver detalhe | Link com os filtros e o contexto de filial existentes. | Aprovada | Aprovada |
| Empresa · Anexos da OS | Visualizar em nova aba para imagem. Baixar para PDF. | Baixar para imagem. Excluir ao fim, com confirmação, em OS aberta ou para administrador de OS encerrada. Anexos em processamento exibem a situação. | Aprovada | Aprovada |
| Empresa · Histórico de peças da OS | Consultar IMEIs quando necessário. Estornar peça fica direto quando é a única ação. | Estornar peça ao fim quando também há consulta de IMEIs. Respeita permissão, situação da OS, saldo e elegibilidade das unidades. | Aprovada | Aprovada |
| Empresa · Estornos de peças da OS | Conferir peças estornadas | Ação direta quando a conferência é permitida e há peças pendentes elegíveis. | Aprovada | Aprovada |
| Empresa · Retornos em garantia | Ver retorno | Link para a OS de retorno na filial. | Aprovada | Aprovada |
| Super Admin · Empresas | Ver detalhes | Bloquear/Desbloquear empresa, com justificativa e confirmação. A entrada Consultar cadastro usava o mesmo destino e foi incorporada a Ver detalhes. | Aprovada | Aprovada |
| Super Admin · Administradores da empresa | Ver usuário | Link com o retorno à empresa. | Aprovada | Aprovada |

Os grids de leitura abrangem os indicadores do dashboard, os saldos consolidados, o histórico de bloqueios, o histórico e a conferência de caixa, as unidades físicas do produto, a prévia da importação, os itens originais e a linha do tempo de vendas, as inspeções registradas e os documentos e históricos consultivos da OS. Os controles de seleção dos formulários, como os módulos da empresa e as unidades para devolução, permanecem vinculados aos campos dos próprios formulários.

## Como repetir a conferência

1. Abra os grids da matriz com registros sintéticos e perfis compatíveis com cada cenário. No navegador, ajuste a área de visualização para 1440×1000 e 390×850.
2. Use `Tab` para alcançar a ação direta e o menu. Abra o menu com `Enter`, percorra os itens com as setas e use `Esc` para confirmar o retorno ao acionador.
3. Confira a coluna **Ações** no desktop e a posição após os dados na ficha mobile. Meça o controle no inspetor do navegador.
4. Repita as variantes de leitura e escrita indicadas na matriz e confira o alvo da confirmação antes de enviar uma operação sobre dados sintéticos.
5. Execute `npm run check` em `frontend/` e `git diff --check` na raiz.

## Verificações da implementação

| Verificação | Resultado |
| --- | --- |
| `npm run lint` | Aprovada com dois avisos preexistentes em `empresa/shell/model/navigation.ts`. |
| `npm run typecheck` | Aprovada. |
| `npm test` | Aprovada. Foram executados 208 testes do Node e 473 testes de interação em 79 arquivos. |
| `npm run build` | Aprovada. |
| `git diff --check` | Aprovada. |
