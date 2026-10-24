# Locais físicos e saldos por local — Issue #62

**Status:** aceito pela equipe em 23/10/2026, conforme confirmação explícita de Pedro no levantamento da issue #62.

O controle apenas por filial não permite validar quantidades disponíveis em cada posição física. A equipe escolheu saldos por local, em vez de mera indicação de localização, e locais independentes, sem hierarquia, para permitir movimentações consistentes entre posições da mesma filial.

## 1. Organização e identificação

- Locais independentes, sem hierarquia, vinculados a uma única empresa/filial.
- Código obrigatório e imutável, único por filial inclusive entre locais inativos: 1–30 caracteres, normalizado para maiúsculas, aceitando letras sem acentos, números, hífen e sublinhado.
- Descrição obrigatória e editável, com 1–120 caracteres após remoção dos espaços externos. Pode se repetir e não funciona como identificador único.
- Não é permitido transferir um local para outra filial.
- Histórico exibe a descrição atual do local. Alterações cadastrais preservam valores anteriores e novos na auditoria.

## 2. Saldos e operações

- Controlar saldo por produto e local; um produto pode ocupar vários locais.
- Local ativo obrigatório nas operações de estoque próprio na loja: destino físico na entrada, origem física na saída e local afetado no ajuste.
- Campos de localização física são distintos dos textos atuais de origem/destino da operação.
- Movimentações entre locais exigem origem e destino diferentes, pertencentes à mesma filial. Não alteram quantidade total da filial, classificação ou custo.
- Impedir saldo negativo por local, inclusive sob concorrência. Saldos, movimentos, unidades envolvidas e auditoria devem permanecer atômicos, com proteção contra repetição.
- Locais representam apenas estoque próprio na loja. Estoque próprio em terceiros permanece separado e sem local interno; movimentar entre locais não executa envio ou recebimento de terceiros.

## 3. Local “Não alocado” e implantação

- Criar automaticamente “Não alocado” por filial, ativo e protegido contra renomeação e inativação.
- Alocar nele os saldos existentes de estoque próprio na loja, preservando totais e auditando a alocação inicial, sem gerar entrada fictícia.
- Permitir escolhê-lo explicitamente em novas entradas; a interface não o seleciona silenciosamente.
- Movimentos anteriores mantêm a ausência de localização e exibem “Local não registrado”.

## 4. Unidades físicas

- Complementação confirmada por Pedro em 23/10/2026: modo de controle explícito `QUANTIDADE` ou `UNIDADES`, obrigatório no cadastro de produto e imutável nesta entrega. Migrar produtos com unidades cadastradas para `UNIDADES` e os demais para `QUANTIDADE`, sem considerar essa classificação uma reconciliação. Produtos por unidades permanecem protegidos contra comandos somente por quantidade até a composição da #55.

- Para produtos individualizados, selecionar as unidades específicas movimentadas; a quantidade deve corresponder à seleção.
- Cada unidade em estoque próprio na loja pertence a exatamente um local.
- Não criar unidades nem associá-las a saldos por suposição.
- Divergências entre saldo e unidades impedem movimentações do produto individualizado até reconciliação explícita e auditada.
- O procedimento de reconciliação da #55 está especificado no Documento 02, adendo RC-01, e no Documento 03, §8.3; sua implementação e validação continuam necessárias para concluir a integração.

## 5. Permissões e ciclo de vida

- Administrador gerencia locais na filial ativa selecionada.
- Operacional consulta e utiliza locais da filial vinculada nas operações autorizadas; não administra o cadastro.
- Super Admin não acessa estoque operacional.
- Inativação exige saldo zero para todos os produtos. Histórico é preservado; local inativo não aceita novas operações e pode ser reativado.
- Não haverá exclusão física de locais.

## 6. Correções

- Movimentos registrados não podem ser editados ou apagados.
- Corrigir por nova movimentação, respeitando saldo atual, com referência ao movimento original e justificativa obrigatória de 1–500 caracteres após remoção dos espaços externos.
- Movimentações normais têm observação opcional, sem justificativa obrigatória.

## 7. Divisão da entrega

- **#62:** backend e frontend de gestão de locais; saldos por local; operação e interface de movimentação entre locais e correção; contratos e migração dos saldos existentes.
- **#55:** integração transacional de unidades, locais e saldos; especificação da reconciliação.
- **#57:** seleção de locais nos formulários gerais de entrada, saída e ajuste; filtros e apresentação de locais nas consultas gerais de estoque.
- Manter os responsáveis atuais. A conclusão integrada exige as três entregas.

## 8. Interface mínima

- Pesquisa por código/descrição e filtro ativo/inativo.
- Cadastro, edição e confirmação de inativação/reativação.
- Consulta de produtos e quantidades por local.
- Movimentação entre locais e movimentação corretiva.
- Histórico filtrável por produto e local, com origem/destino, quantidade, responsável, data/hora e referência de correção.
- Na #57, seleção explícita de local nos formulários gerais de entrada, saída e ajuste.
- Estados de carregamento, vazio, erro e sucesso; acessibilidade; preservação de dados após falhas e prevenção de envios duplicados.

## Aprovação e documentação

As decisões acima foram aceitas pela equipe, conforme confirmação explícita de Pedro em 23/10/2026. Foram incorporadas no [Documento 02, revisão 1.2](../requisitos/02-catalogo-de-requisitos.md), adendo LF-01, e no [Documento 03, revisão 1.5](../arquitetura/03-arquitetura-tecnica-v1.4.md), DC-10 (§8.3). O caminho histórico do Documento 03 foi preservado para compatibilidade dos links.

Na mesma data, Pedro confirmou para a reconciliação da #55: somente administrador da filial ativa confirma; a contagem física orienta cadastros explícitos e ajustes somente da diferença, sem entrada duplicada; unidades não encontradas preservam identidade, IMEIs e histórico, mas não integram o estoque atual nem recebem local fictício. O procedimento, exemplos e critérios estão em RC-01 no Documento 02, com garantias transacionais em DC-10 no Documento 03.

Este registro não implementa funcionalidades nem declara encerradas as issues. A especificação da reconciliação está concluída no alcance documental de RC-01, sem declarar o fluxo implementado ou validado.

Referência: https://github.com/STATURETECH/LTD.2026.2.031/issues/62.
