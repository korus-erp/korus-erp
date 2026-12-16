# Issue 75 — Especificações residuais da Ordem de Serviço

Especificação complementar elaborada na entrevista `grill-with-docs`, iniciada em 13/12/2026 com Pedro Hayashida. Decisões e entendimento final confirmados por Pedro na conversa em 14/12/2026; aceite funcional formal na [issue 75](https://github.com/korus-erp/korus-erp/issues/75) ainda pendente. Este registro não declara aprovação por Matheus nem autoriza implementação antecipada nas issues seguintes. Não substitui os Documentos 01–03.

As rodadas preservam o histórico da deliberação. Nos pontos refinados posteriormente, prevalecem as decisões posteriores e a consolidação ao final, especialmente para caixa fechado e recusa após pagamentos.

## Decisões confirmadas — rodada 1

1. **Consentimento prévio do diagnóstico:** valor exato e autorização expressa registrados antes do início da avaliação, com identificação do cliente, atendente, horário e texto apresentado. Ausência de evidência impede cobrança. Mesmo autorizada, a taxa é cobrável somente na recusa do orçamento (RF-160, CA-82, OS-D06).
2. **Retirada:** quitação obrigatória no fluxo comum. Exceção exclusiva do Administrador, com confirmação explícita, justificativa e auditoria, preservando a dívida integral (OS-D10). Não registrar pagamento fictício.
3. **Estorno financeiro:** exclusivo do Administrador, parcial ou total até o recebido líquido, exigindo caixa original aberto e motivo obrigatório. Novo movimento compensatório vinculado ao pagamento original, sem alteração ou exclusão do ledger. Caixa original fechado fora deste contrato.
4. **Garantia:** prazo individual estruturado em dias corridos, além das condições textuais, contado da entrega efetiva. Sem prazo global automático. OS antigas sem prazo estruturado têm vigência indeterminável e exigem conferência documental (OS-D08).
5. **Itens adiados:** checklist padronizado (#65) e anexos (#66) não são dependências do release. Preservar checklist estruturado, contratos e implementações existentes. Anexos permanecem desabilitados no release até homologação, sem revogação da aprovação documental de anexos privados/DC-11.

## Decisões confirmadas — rodada 2 (14/12/2026)

1. **Canal e evidência:** consentimento presencial específico para a taxa, coletado por atendente autenticado antes da avaliação, com identificação do cliente, valor exato, texto apresentado e confirmação expressa; incluir no comprovante evolutivo. Não depende de assinatura ou anexo. Consentimento remoto fora deste contrato. O aceite posterior da proposta de reparo não substitui essa autorização.
2. **Marco e alterações:** início da avaliação técnica é o limite para registrar consentimento ou aumentar a taxa. Antes desse marco, alteração de valor exige novo consentimento. Depois dele, preservar a evidência; permitir apenas dispensa ou redução justificada e auditada da cobrança. Permissões e revogação pelo cliente ainda em deliberação.
3. **Recusa e sinal:** havendo R$ 100 recebidos e taxa válida de R$ 30, a recusa deixa R$ 30 devidos e R$ 70 a devolver por estorno explícito, sem devolução automática. Sem taxa válida, todo o recebido fica pendente de devolução. Por decisão expressa de Pedro, contemplar também a dispensa da taxa por relacionamento comercial: nesse exemplo, a loja pode assumir a avaliação e devolver os R$ 100. A dispensa altera o valor devido; o estorno registra a devolução. Autoridade e demais condições da dispensa ainda em deliberação.
4. **Recebimento após encerramento:** Administrador ou operacional autorizado da filial pode receber a dívida de OS encerrada em caixa aberto, até o saldo devido, atualizando histórico financeiro e comprovante sem reabrir execução ou custódia.
5. **Correção e devolução:** distinguir recebimento registrado por engano de devolução efetiva ao cliente. Ambos exigem Administrador, motivo e caixa original aberto, preservando o lançamento original. Correção declara recebimento que não ocorreu como registrado; devolução confirma saída efetiva pelo meio original. Nenhuma reduz por si o preço devido pelo serviço.
6. **Retorno em garantia:** abrir nova OS vinculada como solicitação de análise, sem cobertura ou reparo gratuito automáticos. Origem encerrada por reparo, mesma empresa e filial e conferência explícita do aparelho; usar IMEI/serial quando existentes e, na ausência, identificação disponível e conferência física. Vínculo do cliente ainda em deliberação.
7. **Prazo vencido ou indeterminável:** permitir registrar solicitação de atendimento em garantia, sinalizando a condição para decisão fundamentada do Administrador, preservando documentos da origem e sem inventar vigência para OS antigas.

## Decisões confirmadas — rodada 3 (14/12/2026, Q8–Q13)

1. **Dispensa/redução da taxa (Q8):** exclusiva do Administrador, com justificativa, inclusive após pagamento. O valor dispensado deixa de ser devido; eventual devolução permanece uma operação financeira separada.
2. **Revogação anterior à avaliação (Q9):** cliente pode retirar a autorização antes de começar a avaliação; cancelar a taxa, preservar histórico e impedir início da avaliação cobrável com base nessa autorização. Após iniciada a avaliação autorizada, a desistência não apaga o consentimento anterior; permanece possível dispensa pela loja.
3. **Recebimento por recusa (Q10):** permitir receber taxa válida não dispensada enquanto o aparelho aguarda retirada e, se entregue excepcionalmente com dívida por autorização administrativa, após o encerramento. Sempre em caixa aberto da mesma filial, até o saldo devido, sem reabrir a OS.
4. **Estorno após entrega (Q11):** se a correção financeira gerar dívida, manter a OS encerrada e registrar saldo pendente. Exigir confirmação explícita do Administrador sobre esse efeito; não desfazer a entrega física.
5. **Cliente no retorno em garantia (Q12):** usar cliente da origem como referência e identificar separadamente quem entrega o aparelho no retorno. Outra pessoa pode entregar; divergência de titularidade exige análise do Administrador, sem alteração silenciosa do histórico original.
6. **Cobertura (Q13):** decisão fundamentada exclusiva do Administrador, apoiada no diagnóstico técnico, com conclusão, justificativa e serviços cobertos. Negativa não autoriza automaticamente cobrança ou reparo; serviço pago exige proposta e aceite do cliente.

As pendências de permissões, revogação e vínculo de cliente mencionadas na rodada 2 ficam resolvidas no alcance acima.

## Decisões confirmadas — rodada 4 (14/12/2026, Q14–Q18)

- **Devolução com caixa original fechado (Q14):** Administrador escolhe caixa aberto da mesma filial, original ou outro. Registrar devolução na data atual vinculada ao pagamento original, preservando recebimento e fechamento anteriores. Se não puder efetivar a devolução, manter pendência visível até a conclusão. Dinheiro exige saldo suficiente no caixa escolhido; PIX/cartão preservam meio original sem exigir numerário na gaveta. Esta decisão substitui a exigência de caixa original aberto das rodadas 1 e 2 para devoluções efetivas. Não define por inferência a retificação de recebimento inexistente em caixa fechado.
- **Confirmação manual (Q15):** mostrar OS, pagamento original, valor, meio e caixa escolhido; Administrador informa motivo e confirma explicitamente devolução efetiva. Para PIX/cartão, realizar operação no banco/operadora antes da confirmação; Korus registra declaração manual, sem executar ou verificar automaticamente transação bancária. Solicitação ainda pendente na operadora não equivale a devolução concluída. Registrar responsável e data/hora. Correção de lançamento inexistente tem confirmação distinta, declarando erro sem devolução ao cliente.
- **Redução comercial do reparo (Q16):** exclusiva do Administrador, justificada e auditada, preservando proposta original. Exemplo: preço de R$ 300 já pago reduzido a R$ 250 gera R$ 50 pendentes de devolução, sem estorno automático. Ajuste não muda serviços nem condições de garantia; mudança de escopo exige nova proposta e aceite.
- **Reparo coberto (Q17):** após reconhecimento administrativo da cobertura, apresentar proposta de reparo em garantia com valor zero, identificar serviços cobertos e exigir aceite pelo fluxo existente antes da execução. Não cobrar diagnóstico desse atendimento coberto.
- **Cadeia de retornos (Q18):** novo retorno vincula-se ao atendimento anterior e preserva identificação da primeira OS da cadeia. Cada atendimento mantém histórico, prazo individual e condições de garantia, sem copiar ou renovar automaticamente o prazo anterior.

## Decisões confirmadas — rodada 5 (14/12/2026, Q19–Q22)

- **Retificação histórica (Q19):** recebimento inexistente descoberto após fechamento exige retificação administrativa vinculada ao lançamento original, motivo e auditoria. Corrigir o total recebido da OS e apresentar retificação junto ao histórico do caixa antigo, preservando fechamento e contagens originais. Não gerar saída no caixa atual nem declarar devolução que não ocorreu. Esta decisão substitui a limitação anterior de caixa original aberto para esse caso.
- **Contagem da garantia (Q20):** entrega é dia zero; contar dias corridos a partir do dia seguinte e considerar até o fim do último dia no horário local da filial. Exemplo: entrega em 10/12 com 30 dias resulta em último dia 09/01. Preservar data de entrada da solicitação ainda que análise seja posterior. Contagem não determina cobertura automática nem afasta direitos legais aplicáveis.
- **Pagamento e recusa (Q21):** manter recebimento somente após autorização de proposta; não introduzir adiantamento anterior ao primeiro aceite. Sinal seguido de recusa pode ocorrer após autorização de primeira proposta e recusa de nova versão. Recusa não apaga serviços executados sob autorização anterior: Administrador discrimina valor devido e eventual devolução, preservando versões. O exemplo simplificado de R$ 100 recebidos e R$ 30 de taxa só resulta em R$ 70 a devolver se não houver outros serviços autorizados devidos; dispensada a taxa e inexistindo outro valor devido, devolver R$ 100.
- **Cobertura parcial (Q22):** reparo coberto na OS de garantia; serviço adicional pago em outra OS com orçamento e aceite próprios. Não misturar cobrança de serviço adicional com proposta gratuita de garantia.

## Consolidação dos contratos funcionais

### Diagnóstico e valor devido

- Consentimento presencial prévio é independente do aceite da proposta. Registrar cliente, atendente autenticado, instante, texto e valor exato. Sem evidência anterior à avaliação, não cobrar taxa. Preservar alterações e revogações no histórico e comprovante evolutivo.
- Início da avaliação impede consentimento retroativo ou aumento. Cliente pode revogar antes desse marco. Administrador pode reduzir ou dispensar taxa com motivo auditado, inclusive depois do pagamento, sem apagar a autorização.
- Taxa só é exigível na recusa. Reparo autorizado e executado segue valores e versões autorizados; redução comercial administrativa preserva proposta, serviços e condições de garantia. Não gerar pagamentos ou devoluções automáticos ao ajustar valor devido.
- Exibir separadamente valor devido, recebido líquido, saldo a receber e valor a devolver. Um excedente recebido não representa dívida do cliente. Retificações e devoluções afetam o recebido líquido; dispensa/redução afeta o devido.

### Retirada e recebimentos

- Fluxo comum exige quitação do saldo a receber. Administrador pode autorizar entrega com saldo pendente, confirmando objeto, efeito e justificativa, com auditoria e preservação da dívida.
- Recebimentos de reparo ou taxa válida de recusa usam caixa aberto da filial e podem ocorrer após encerramento até o saldo devido. Encerramento da custódia e máquina de estados principal permanecem preservados.
- Correção financeira após retirada pode gerar saldo pendente, com confirmação explícita administrativa, sem desfazer entrega ou reabrir OS. Pendência de devolução ao cliente deve continuar visível, sem ser apresentada como devolução concluída.

### Devolução efetiva e correção de lançamento

- Exclusivas do Administrador, justificadas, vinculadas a pagamentos originais e limitadas ao valor ainda não compensado de cada pagamento. Preservar ledger, lançamentos e auditoria; não excluir nem editar o recebimento original.
- Devolução efetiva usa caixa aberto da mesma filial escolhido pelo Administrador e meio original, no instante atual. Caixa original pode estar fechado; seu fechamento não muda. Dinheiro exige saldo suficiente. Não usar sangria para simular devolução.
- PIX/cartão exigem confirmação manual de devolução já realizada; solicitação pendente não equivale a sucesso, nem há integração bancária automática implícita. Na apuração, compensação eletrônica pode superar entradas do mesmo meio no caixa atual, sem representar falta de dinheiro físico, conforme precedente VND-06.
- Erro de registro sem recebimento efetivo é correção, não devolução ao cliente. Após fechamento, retificação vinculada apresenta o efeito na OS e no histórico corrigido sem reescrever fechamento, contagens ou gerar saída no caixa atual. Preservar distinção entre visão original fechada e informação retificada.
- Redução de preço, dispensa da taxa, pendência de devolução e confirmação da saída são fatos distintos e rastreáveis.

### Retorno em garantia

- Nova OS vinculada ao atendimento anterior, preservando raiz da cadeia, mesma empresa/filial, aparelho conferido e cliente da origem como referência. Identificar separadamente entregante; divergência de titularidade exige análise administrativa. Não exigir IMEI inexistente em registro histórico; conferir identificação disponível e aparelho físico.
- Origem deve estar encerrada por reparo. Nunca reabrir OS original ou conceder garantia de reparo a encerramento por recusa. Prazo individual estruturado em dias corridos, condições e entrega efetiva determinam a informação de vigência; ausência de prazo estruturado em OS antiga é indeterminável, não prazo inventado.
- Registrar solicitação mesmo vencida ou com vigência indeterminável, sinalizando condição. Administrador decide cobertura com fundamento no diagnóstico; a data da solicitação é preservada. Direitos legais não são automaticamente excluídos pelo indicador de prazo.
- Reconhecida cobertura: proposta de valor zero, serviços identificados e aceite do cliente antes da execução pelo fluxo existente; sem taxa de diagnóstico nesse atendimento coberto. Negativa não autoriza cobrança ou reparo por si. Serviço pago adicional usa outra OS.
- Atendimento sucessivo mantém prazo e condições individuais, sem cópia ou renovação automática dos anteriores. Preservar todos os vínculos e documentos da cadeia.

## Invariantes e impactos para as issues de implementação

- Aplicar autorização no backend, filial ativa da sessão, `AuthorizedTenantTransactionExecutor`, RLS e contexto na mesma transação/conexão. Super Admin, outra empresa/filial e contexto consolidado não operam esses comandos.
- Persistir mutações e auditoria atomicamente, sem credenciais, tokens ou dados pessoais desnecessários. Confirmar operações sensíveis e preservar entradas após falha recuperável.
- Reutilizar idempotência, serialização e validações existentes para impedir dupla devolução, dupla retificação e recebimento acima do saldo, inclusive em concorrência e repetição após resposta incerta.
- A devolução em outro caixa tem precedente normativo em VND-06. A inspeção do código não identificou estorno financeiro disponível: tipos de movimento, vínculos, constraints, projeções, comprovantes e contratos precisam de adaptação nas issues autorizadas. Não representar a aprovação documental como integração ou homologação.
- Novas decisões abrangem garantia com valor zero, recebimento em recusa/encerramento, ajuste comercial e retificação histórica. O desenho de schema, migrações e endpoints cabe à implementação autorizada; não está definido por inferência nesta entrevista.
- Checklist padronizado (#65) e anexos (#66) continuam adiados no release; preservar checklist, custódia e autorização estruturados. Existência de código de anexos não atesta homologação nem autoriza habilitar uploads.

## Casos de aceite derivados da entrevista — não executados

| Caso | Resultado esperado |
| --- | --- |
| Taxa sem consentimento, consentimento posterior ou aumento após avaliação | Cobrança rejeitada; nenhuma evidência retroativa |
| Revogação antes da avaliação | Taxa cancelada e histórico preservado |
| Recusa sem outros serviços devidos: recebido R$ 100 e taxa R$ 30 | R$ 70 pendentes de devolução, sem estorno automático |
| Mesmo caso com dispensa administrativa integral da taxa | R$ 100 pendentes de devolução e motivo da dispensa registrado |
| Recusa de nova versão após serviço autorizado anterior | Discriminar valores devidos sem apagar execução ou pagamentos anteriores |
| Retirada com saldo, sem exceção administrativa | Entrega bloqueada pelo saldo a receber |
| Retirada excepcional autorizada e pagamento posterior | Dívida preservada até recebimento em caixa aberto; OS permanece encerrada |
| Pagamento R$ 300 e redução comercial para R$ 250 | R$ 50 a devolver; proposta original imutável |
| Devolução de pagamento de caixa já fechado | Saída no caixa aberto escolhido, vínculo ao original e fechamento anterior intacto |
| PIX apenas solicitado ou dinheiro sem saldo suficiente | Não confirmar devolução concluída |
| Recebimento inexistente em caixa fechado | Retificação vinculada corrige total da OS, sem saída fictícia no caixa atual |
| Repetição ou concorrência de recebimento/compensação | Sem efeito duplicado nem ultrapassar limites por pagamento/OS |
| Garantia: entrega 10/12, prazo 30 dias | Último dia 09/01, até fim do dia local; preservar instante de solicitação |
| Garantia vencida, indeterminável ou aparelho sem IMEI histórico | Permitir registro sinalizado e análise, sem cobertura automática |
| Cobertura reconhecida e serviço adicional pago | Proposta gratuita aceita na OS de garantia; adicional em outra OS |
| Segundo retorno | Vínculo ao atendimento anterior e raiz preservados; prazo individual explícito |
| Outra empresa/filial, Super Admin ou falha de auditoria | Acesso indevido impedido; falha de auditoria reverte mutação |

## Estado de conclusão documental

Q1–Q22 respondidas no alcance registrado. Consolidação e casos de aceite revisados com confirmação final de entendimento por Pedro em 14/12/2026. Aceite funcional formal na issue pelo responsável permanece pendente e não pode ser atribuído a Matheus por inferência. Nenhum código, migration, integração, teste funcional, commit, push ou publicação no GitHub foi realizado nesta entrevista.
