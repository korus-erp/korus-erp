# Núcleo transacional de OS, recepção, propostas e decisões — Issues #88 e #91

## MVP-10 — projeções de histórico e privacidade

AUD-02–04 do Documento 02 preservam o acesso autorizado à OS da própria filial,
inclusive ao histórico de outros colaboradores, sem conceder autorização para
executar seus comandos. `custodia` passa a incluir `responsavelUsuarioId`, já
persistido no evento, sem copiar e-mail ou outros dados cadastrais do responsável.
As observações da custódia e os motivos/observações no histórico de correções de
peças recebem minimização de dados pessoais incidentais e segredos reconhecíveis.
Os registros de negócio originais permanecem intactos. Os históricos têm projeções
explícitas, sem JSON de auditoria, credenciais, chaves de idempotência ou hashes.
Cadastros, recibos e documentos operacionais necessários continuam sujeitos aos
contratos e autorizações existentes; não recebem mascaramento global.

Regex é proteção adicional, sem garantia de identificar todo dado pessoal ou
segredo em texto arbitrário. Não inserir dados pessoais desnecessários em motivos.
Não há novas telas, exportação ou consulta genérica de auditoria.

## S04-14 — conclusão técnica, garantia e retirada

Na rota de filial ativa, `POST /:osId/execucao/concluir` recebe
`{ chaveIdempotencia: UUID, numeroVersao: inteiro, resultadoTecnico: texto,
condicaoFinal: texto, garantiaPrazoDias: inteiro positivo }`. O ator deve ser Administrador ou técnico operacional
atribuído. A OS precisa estar `EM_EXECUCAO`, com a versão vigente autorizada e
o aparelho sob custódia da filial. O comando registra resultado, condição,
versão, prazo individual e termos de garantia de `condicoesGarantia` da proposta.
`conclusao.pecasAplicadas` no recibo registra cada uso
com quantidade líquida positiva após os estornos efetivados, sem nova baixa.
Estornos aguardando conferência já reduzem a quantidade aplicada; sua
conferência posterior não altera esse retrato histórico. A vigência fica nula
até a entrega. Retorna situação, garantia e `repetido`. Uma chave repetida com
mesmo conteúdo e ator não grava outro efeito; se a retirada já ocorreu, o
replay informa o estado e o início da garantia atuais. Conteúdo diferente
recebe 409.

`POST /:osId/retirada` recebe `{ chaveIdempotencia: UUID,
recebedorIdentificacao: texto, excecaoFinanceira?: { confirmada: true, justificativa: texto } }`. Administrador ou operacional da filial ativa
pode entregar a OS `PRONTA_PARA_RETIRADA` ou
`RECUSADA_AGUARDANDO_RETIRADA`. O servidor registra o instante efetivo, ator,
recebedor, evento único `ENTREGA_CLIENTE`, motivo `REPARO_REALIZADO` ou
`ORCAMENTO_RECUSADO`, recibo seguinte e auditoria na mesma transação.
Reparo inicia a vigência individual da garantia no instante da retirada;
recusa não cria garantia. A resposta contém situação, motivo, instante e
`repetido`. Outra chave depois da retirada recebe 409.
Ambos os comandos reservam a chave em `chaves_os`, compartilhada entre os
comandos de OS da empresa; reutilização cruzada recebe 409.
`numeroVersao` aceita inteiros positivos até `2147483647`; resultado técnico
e condição final aceitam até 2000 caracteres cada, e a identificação do
recebedor até 200, após remoção de espaços nas pontas. Os checks SQL aplicam
os mesmos limites.

O detalhe da OS expõe `conclusao`, `garantia` e `retirada` sob autorização e RLS;
as chaves de idempotência não aparecem. Recibos anteriores são imutáveis. O
recibo novo conserva os dados anteriores e acrescenta a conclusão ou retirada.
A retirada comum exige quitação do saldo a receber. A exceção financeira exige
Administrador, confirmação e justificativa, e mantém integralmente a dívida.
O fechamento da custódia é independente dos recebimentos posteriores.

## Leitura de OS — Issue #90

As consultas abaixo retornam `Cache-Control: no-store`, inclusive nos erros
de autenticação e autorização. Não alteram dados.
Super Admin recebe 403. Administrador e Operacional podem ler uma filial ativa
autorizada; Operacional só lê sua filial vinculada. Apenas Administrador pode
usar as rotas consolidadas, que incluem somente filiais ativas da empresa.

| Rota | Escopo |
| --- | --- |
| `GET /empresas/:empresaId/filiais/:filialId/ordens-servico` | Lista da filial |
| `POST /empresas/:empresaId/filiais/:filialId/ordens-servico/busca` | Busca da filial por JSON, HTTP 200 |
| `GET /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId` | Detalhe da filial |
| `GET /empresas/:empresaId/ordens-servico` | Lista consolidada |
| `POST /empresas/:empresaId/ordens-servico/busca` | Busca consolidada por JSON, HTTP 200 |
| `GET /empresas/:empresaId/ordens-servico/:osId` | Detalhe consolidado |

Listagens e buscas aceitam `pagina` (inteiro positivo, padrão 1, máximo 100000),
`limite` (inteiro positivo, padrão 20, máximo 100) e `situacao` (um dos estados
oficiais abaixo), todos como strings. Envie `cpf` (CPF completo válido,
comparação exata) e `busca` (trecho literal de 1 a 100 caracteres do nome do
cliente, marca ou modelo, sem distinguir maiúsculas) no corpo JSON do POST. A
busca exige a origem autorizada das demais requisições POST. As consultas
consolidadas também aceitam `filialId`, UUID de filial ativa autorizada. Parâmetros desconhecidos,
duplicados, arrays ou inválidos retornam 400. Filial fora do escopo retorna
403 neutro. No caminho de filial, `filialId` malformado ou não autorizado
retorna 403 pelo `FilialGuard`. No filtro consolidado, `filialId` malformado
retorna 400 `VALIDATION`. `osId` malformado retorna 400 `VALIDATION`; UUID
válido de OS inexistente ou fora do escopo retorna 404 `NOT_FOUND`.

Estados aceitos: `RECEBIDA`, `EM_DIAGNOSTICO`, `AGUARDANDO_DECISAO`,
`AUTORIZADA`, `EM_EXECUCAO`, `EM_TERCEIRO`, `PRONTA_PARA_RETIRADA`,
`RECUSADA_AGUARDANDO_RETIRADA`, `ENCERRADA`.

Resposta paginada, ordenada por `criadaEm DESC, id DESC`:

```json
{
  "itens": [{
    "id": "uuid", "empresaId": "uuid", "filialId": "uuid",
    "situacao": "RECEBIDA", "motivoEncerramento": null,
    "cliente": { "nome": "João da Silva" },
    "aparelho": { "marca": "Samsung", "modelo": "Galaxy A15" },
    "criadaEm": "2026-11-11T12:00:00.000Z",
    "atualizadaEm": "2026-11-11T12:00:00.000Z",
    "propostaVigente": null
  }],
  "total": 1, "pagina": 1, "limite": 20
}
```

`propostaVigente` é a versão de maior `numeroVersao` persistida; quando
presente na lista, contém apenas `id`, `numeroVersao`, `situacao` e
`valorTotal` decimal em string. O detalhe segue `OrdemServicoPublica` e
acrescenta `propostas`, `propostaVigente` completa e `recibos` em ordem de
versão; `recibo` permanece a última versão, como no POST existente. Exemplo
resumido de detalhe:

```json
{
  "id": "uuid", "empresaId": "uuid", "filialId": "uuid",
  "situacao": "AGUARDANDO_DECISAO", "motivoEncerramento": null,
  "cliente": { "cpf": "52998224725", "nome": "João da Silva", "telefone": "11988887777" },
  "aparelho": { "marca": "Samsung", "modelo": "Galaxy A15", "cor": null,
    "identificadores": [{ "tipo": "IMEI", "valor": "490154203237518" }] },
  "defeitoRelatado": "Tela trincada", "checklistEstruturaVersao": 1,
  "checklist": [{ "item": "Tela", "condicao": "Trincada", "observacao": null }],
  "custodia": [{ "tipo": "RECEBIMENTO_FILIAL", "responsavelUsuarioId": "uuid", "observacao": null,
    "ocorridoEm": "2026-11-11T12:00:00.000Z" }],
  "propostas": [{ "id": "uuid", "osId": "uuid", "numeroVersao": 1,
    "situacao": "AGUARDANDO_DECISAO", "tipo": "ORCAMENTO",
    "diagnostico": "Tela trincada", "taxaDiagnostico": null,
    "itens": [{ "descricao": "Tela", "quantidade": 1, "valorUnitario": "299.90" }],
    "valorTotal": "299.90", "condicoes": null, "condicoesGarantia": null,
    "criadaEm": "2026-11-11T12:00:00.000Z" }],
  "propostaVigente": { "id": "uuid", "osId": "uuid", "numeroVersao": 1,
    "situacao": "AGUARDANDO_DECISAO", "tipo": "ORCAMENTO",
    "diagnostico": "Tela trincada", "taxaDiagnostico": null,
    "itens": [{ "descricao": "Tela", "quantidade": 1, "valorUnitario": "299.90" }],
    "valorTotal": "299.90", "condicoes": null, "condicoesGarantia": null,
    "criadaEm": "2026-11-11T12:00:00.000Z" },
  "recibo": { "versao": 2, "conteudo": {},
    "geradoEm": "2026-11-11T12:00:00.000Z" },
  "recibos": [
    { "versao": 1, "conteudo": {}, "geradoEm": "2026-11-11T11:00:00.000Z" },
    { "versao": 2, "conteudo": {}, "geradoEm": "2026-11-11T12:00:00.000Z" }
  ],
  "criadaEm": "2026-11-11T12:00:00.000Z",
  "atualizadaEm": "2026-11-11T12:00:00.000Z"
}
```

Não há histórico artificial de estados nem fluxo de pagamento. Os GETs desta
seção são somente de leitura; as rotas de escrita estão documentadas nas seções
seguintes. Erros de leitura seguem `{ statusCode, code, message, requestId }`
(400/403/404).

Autenticação usa a sessão existente; mutações mantêm a proteção de Origin.
Rotas-base: `/empresas/:empresaId/filiais/:filialId/ordens-servico`. Erros seguem
`{ statusCode, code, message, requestId }`. Recepção: ADMINISTRADOR ou OPERACIONAL
da filial ativa. A publicação administrativa de proposta aceita ADMINISTRADOR
ou OPERACIONAL autorizado da filial ativa, independentemente de atribuição à
OS, validada também na transação/RLS. Diagnóstico e execução técnica continuam
restritos ao Administrador ou técnico atribuído. Super Admin não acessa OS.

## Operações HTTP

### `POST /` — receber equipamento e abrir OS

Cria a OS em `RECEBIDA`, com checklist inicial, custódia `RECEBIMENTO_FILIAL`,
recibo lógico evolutivo versão 1 e auditoria na mesma transação. Retorna 201
com `{ ordemServico, repetido }`.

```json
{
  "chaveIdempotencia": "uuid",
  "cliente": { "cpf": "529.982.247-25", "nome": "João da Silva", "telefone": "(11) 98888-7777" },
  "aparelho": {
    "marca": "Samsung",
    "modelo": "Galaxy A15",
    "cor": "Azul",
    "identificadores": [
      { "tipo": "IMEI", "valor": "490154203237518" },
      { "tipo": "SERIAL", "valor": "F2LN4QK" }
    ]
  },
  "defeitoRelatado": "Tela trincada",
  "checklist": [
    { "item": "Tela", "condicao": "Trincada", "observacao": "Canto direito" }
  ]
}
```

Regras:
- `cliente` (CPF válido com dígitos verificadores, nome, telefone), `defeitoRelatado`
  e `checklist` (mínimo 1 item) são obrigatórios. `marca`, `modelo`, `cor`,
  identificadores e `observacao` são opcionais; o aparelho exige marca, modelo ou
  ao menos um identificador. IMEI valida Luhn (DC-01); serial é texto livre.
- Idempotência: a chave é UUID única por empresa; o hash SHA-256 vincula apenas
  filial + chave + aparelho (marca/modelo/cor) + defeito + itens do checklist
  (nome e condição). **CPF, nome, telefone, identificadores e observações ficam
  fora do hash** e são comparados campo a campo contra a linha persistida no
  replay (evita reversão por força bruta de dados pessoais).
- Replay com conteúdo idêntico retorna a OS original sem novas linhas ou
  auditoria; chave reutilizada com conteúdo incompatível responde 409.

### `POST /:osId/propostas` — registrar diagnóstico e publicar proposta vN

Publica a versão 1 (`AGUARDANDO_DECISAO`) e transita a OS de `RECEBIDA` para
`AGUARDANDO_DECISAO` (matriz S04-01), com recibo versão 2 e auditoria. Retorna
201 com `{ proposta, ordemServicoSituacao, repetido }`.

```json
{
  "chaveIdempotencia": "uuid",
  "tipo": "ORCAMENTO",
  "diagnostico": "Tela trincada; substituição recomendada.",
  "itens": [
    { "descricao": "Tela original", "quantidade": 1, "valorUnitario": "299.90" }
  ],
  "condicoes": "Peça com garantia do fornecedor.",
  "condicoesGarantia": "90 dias a partir da retirada."
}
```

Regras:
- `ORCAMENTO` exige itens; o valor total é calculado em centavos (BigInt, exato,
  DC-03) — enviar `valorTotal` é rejeitado. `PRECO_ACORDADO` (RN-182) exige
  `valorTotal` e rejeita itens; o termo continua em `AGUARDANDO_DECISAO`
  aguardando confirmação explícita do cliente antes da execução (RN-183).
- `incluirTaxaDiagnostico: true` usa o valor da autorização presencial ativa
  registrada antes da avaliação. O servidor define a taxa e o banco valida a
  evidência. O comando HTTP rejeita uma taxa fornecida pelo cliente do endpoint.
- Uma mudança material cria `vN+1`, marca a versão anterior `SUBSTITUIDA`,
  invalida seus links e recoloca a OS em `AGUARDANDO_DECISAO`. Republicar o
  mesmo conteúdo com outra chave responde 409.
- Replay: compara hash + `osId` + ator; incompatível → 409.

## S04-08 — decisões e links (Issue #91)

As rotas administrativas abaixo usam a mesma base, sessão, proteção de Origin
e autorização de escrita da filial ativa. Todas exigem `chaveIdempotencia`
UUID no corpo. `numeroVersao` é inteiro positivo e deve ser a versão vigente
exata. As respostas de escrita repetida incluem `repetido: true` e não criam
recibo ou auditoria adicionais.

| Método e caminho | Corpo adicional | Resposta 201 |
|---|---|---|
| `POST /:osId/decisoes/presencial` | `numeroVersao`, `tipo` (`AUTORIZADA` ou `RECUSADA`), `clienteIdentificacao` e `referenciaManifestacao` | `decisaoId`, `numeroVersao`, `situacao`, `repetido` |
| `POST /:osId/propostas/:propostaId/links` | Nenhum | `linkId`, `expiraEm`, `numeroVersao`, `repetido`, `token` |
| `POST /:osId/links/:linkId/revogacao` | Nenhum | `linkId`, `repetido` |

O token é devolvido somente na primeira emissão; em replay idempotente,
`token: null`. Ele tem 32 bytes aleatórios, é persistido apenas como SHA-256
e vence 48 horas após a emissão. Uma nova emissão após o vencimento não reativa
o link antigo. Substituição, decisão, encerramento e revogação tornam o link
inutilizável. A proposta continua pendente quando o link vence. Revogação e
emissão são auditadas sem registrar o token.

Na publicação de `vN+1`, a auditoria da própria publicação inclui
`linksRevogados`: IDs ordenados dos links da versão anterior invalidados por
essa substituição. `revogada_por_versao` identifica a causa em cada link; hashes
e tokens não entram no evento. O conferidor de agregado associa cada recibo a
um único evento pela ação e pela versão exata do recibo (v1/v2 legados e v3+),
rejeitando eventos ausentes, duplicados ou com campos anuláveis incompatíveis.
Um trigger impõe as transições completas de situação da proposta, inclusive
quando políticas RLS permissivas poderiam combinar `USING` e `WITH CHECK` de
políticas diferentes.

Rotas públicas sem sessão, com token exclusivamente no header `X-OS-Token`:

| Método e caminho | Corpo | Resultado |
|---|---|---|
| `GET /publico/ordens-servico/proposta` | Nenhum | `propostaId`, `numeroVersao`, `tipo`, `diagnostico`, `itens`, `valorTotal`, `condicoes`, `condicoesGarantia`, `terceirizacoes` (`id`, `escopo`, `prestadorAcordado`) |
| `POST /publico/ordens-servico/proposta/decisao` | `chaveIdempotencia`, `numeroVersao`, `tipo` (`AUTORIZADA` ou `RECUSADA`) | `decisaoId`, `numeroVersao`, `situacao`, `repetido` (201) |

O GET não consome o link e não altera a OS. O POST confirma a manifestação
explícita, consome o link e registra decisão, recibo e auditoria na mesma
transação. A recusa leva a `RECUSADA_AGUARDANDO_RETIRADA`; a aprovação leva a
`AUTORIZADA`. Token ausente, vencido, revogado, consumido ou de versão antiga
não revela dados da OS. As respostas públicas usam `Cache-Control: no-store`
e `Referrer-Policy: no-referrer`. A página da #96 pode carregar o token no
fragmento da URL e enviá-lo no header, sem incluí-lo no caminho ou query da API.

O SQL público consulta apenas o hash de um token válido e expõe projeção mínima.
As funções restritas `SECURITY DEFINER` definem `app.current_empresa_id` e
`app.current_filial_id` dentro da própria transação e conexão da consulta ou
decisão. A credencial runtime não recebe SELECT/INSERT/UPDATE nas tabelas de
links/decisões, EXECUTE do núcleo privado nem acesso genérico às propostas.
Os comandos administrativos mantêm o executor de transação autorizada e RLS.

## S04-10 — atribuição técnica e custódia externa

Rotas protegidas pela mesma sessão, proteção de Origin, autorização de filial
ativa e `AuthorizedTenantTransactionExecutor`. A atribuição é exclusiva do
ADMINISTRADOR; os demais comandos aceitam ADMINISTRADOR ou o OPERACIONAL
atribuído, sem conceder um novo perfil. A autorização e a matriz de estados
continuam centralizadas em `OrdensServicoService`/`estados.ts`; as policies e
triggers PostgreSQL reforçam os mesmos limites e a atomicidade.

| Método e caminho | Corpo | Resultado 201 |
|---|---|---|
| `POST /:osId/tecnico` | `{ "usuarioId": "uuid" }` | `{ ordemServico, repetido }` |
| `POST /:osId/diagnostico/iniciar` | Nenhum | `{ ordemServicoId, situacao: "EM_DIAGNOSTICO" }` |
| `POST /:osId/execucao/iniciar` | Nenhum | `{ ordemServicoId, situacao: "EM_EXECUCAO" }` |
| `POST /:osId/custodia/saida-terceiro` | `{ "numeroVersao": 1, "terceirizacaoId": "uuid", "observacao": "Oficina externa Alfa" }` | `{ evento, ordemServicoSituacao: "EM_TERCEIRO" }` |
| `POST /:osId/custodia/retorno-filial` | `{ "observacao": "Aparelho conferido na filial" }` | `{ evento, ordemServicoSituacao: "EM_EXECUCAO" }` |

A atribuição aceita somente OPERACIONAL ativo e habilitado da mesma empresa e
filial. Repetir a atribuição já vigente retorna `repetido: true` sem nova
auditoria; outra atribuição é uma alteração auditada com antes/depois. Tentativas
por não administrador ou para usuário fora do vínculo autorizado são negadas.
No detalhe da OS, `tecnicoUsuarioId`, `tecnicoAtribuidoPor` e
`tecnicoAtribuidoEm` identificam a atribuição vigente; a listagem resumida não
expõe esses dados.

A FK da atribuição referencia o ID do usuário; a filial ativa do técnico é
validada no momento da atribuição. A transferência de filial da S04-02 preserva
o ID histórico na OS e revoga a sessão anterior. O usuário transferido não
executa comandos na filial antiga; o administrador pode reatribuir a OS.

Iniciar diagnóstico aplica a transição central a partir de `RECEBIDA`.
Iniciar execução exige proposta vigente autorizada e transição válida; OS em
`EM_TERCEIRO` deve primeiro registrar o retorno. O envio ao prestador exige
proposta vigente autorizada e OS `AUTORIZADA` ou `EM_EXECUCAO`; retorno somente
é aceito durante `EM_TERCEIRO`. O retorno não autoriza por si só outra proposta
ou altera estoque/caixa.

`observacao` é obrigatória na saída, aparada e limitada a 500 caracteres. É o
campo existente usado para identificar o prestador, não um cadastro de
fornecedores. No retorno, `observacao` é obrigatória e registra a conferência
do equipamento, com o mesmo limite de 500 caracteres. Eventos externos são append-only e
aparecem na timeline `custodia` do detalhe, ordenados com o recebimento inicial.
O evento e a transição da OS são gravados na mesma transação; falha na auditoria
reverte ambos. Auditorias usam `ORDEM_SERVICO_TECNICO`/
`ORDEM_SERVICO_CUSTODIA`, registram ator, estado/tipo e valores anteriores/
novos quando aplicável, sem copiar a observação do prestador.
A leitura consolidada do Administrador inclui esses eventos somente para
filiais ativas da própria Empresa, conforme a policy RLS de leitura da OS.

Decisão do responsável para a revisão local do PR #117 em 13/11/2026: manter
envio e retorno restritos ao técnico atribuído ou Administrador, e aceitar
`observacao` na saída como identificação suficiente do prestador nesta entrega
da #93. O recorte diverge da permissão logística de OS-D02/OS-D07 e não altera
o texto normativo do Documento 02. A versão vigente autorizada continua sendo
exigida antes do envio; mudanças materiais da proposta continuam exigindo nova
autorização conforme OS-D03.

Decisão do responsável nesta revisão: qualquer operacional autorizado da
filial ativa pode publicar administrativamente uma proposta. Diagnóstico e
execução técnica continuam restritos ao técnico atribuído ou Administrador.
A conferência no retorno é obrigatória e persistida na observação do evento;
o texto livre não é copiado para auditoria.

### Terceirização autorizada por versão (revisão P1 do PR #117)

Contrato aprovado pelo responsável nesta revisão: a publicação aceita
`terceirizacoes`, lista de até 100 objetos `{ id, escopo, prestadorAcordado }`.
O ID é UUID único na versão; escopo é texto obrigatório de até 2000 caracteres;
prestador acordado é opcional (null) ou texto de até 500 caracteres. Textos são
aparados. Campo omitido significa lista vazia, sem terceirização prevista.
Não existe cadastro de fornecedores. Cada item identifica um escopo indivisível
para o comando de saída; outro escopo exige publicação de nova versão.

O conteúdo integra a proposta imutável, o hash de idempotência quando não vazio,
a consulta pública do link e os recibos de publicação e decisão. A decisão
existente referencia a proposta e sua versão por FK; o recibo da decisão conserva
exatamente o snapshot autorizado. Incluir/remover item ou alterar ID, escopo ou
prestador exige nova versão e autorização explícita; links substituídos seguem
as regras existentes. A versão não pode mudar durante `EM_TERCEIRO`.

A saída exige `numeroVersao` inteiro positivo e `terceirizacaoId` UUID, além da
`observacao` que identifica o prestador efetivo. Na mesma transação e sob lock da
OS, serviço e SQL exigem versão vigente autorizada e item existente nessa versão.
Se há prestador acordado, o nome em `observacao` deve corresponder após redução de
espaços e comparação sem distinção de maiúsculas/minúsculas. Sem prestador acordado,
qualquer prestador identificado pode executar o escopo selecionado. Não se aceita
somente o estado genérico AUTORIZADA nem conferência manual como prova.

A saída persiste versão e ID do item; a FK impede vínculo com versão inexistente,
e o trigger verifica também decisão autorizada, escopo, prestador e atribuição.
Incompatibilidade retorna 409 antes de qualquer mutação; formato inválido retorna
400. SQL direto com runtime também rejeita incompatibilidades. Repetir a saída
em EM_TERCEIRO ou o retorno fora desse estado retorna 409; o lock serializa
concorrentes. Nenhum estado novo foi criado. Auditoria referencia o evento imutável,
sem copiar nomes/escopos livres. O retorno mantém a conferência obrigatória.

Propostas históricas com coluna SQL NULL não comprovam terceirização. Elas
continuam legíveis, seus recibos não são reescritos e uma nova saída requer nova
versão explicitamente autorizada. Saídas históricas sem vínculo permanecem como
legado; o retorno ainda pode ser registrado com conferência. O hash de comandos
sem terceirização é preservado para repetição idempotente histórica.

### Compatibilização normativa aprovada em 13/11/2026

O responsável aprovou nesta finalização do PR #117 o recorte de envio/retorno ao
Administrador no contexto da filial ativa ou técnico operacional atribuído.
Documento 02 revisão 1.4 atualiza OS-D02, as linhas de envio/retorno em OS-D01
e o parâmetro 2; Documento 03 revisão 1.7 atualiza o parâmetro técnico
correspondente. A publicação administrativa por qualquer operacional da filial
ativa permanece permitida, sem ampliar diagnóstico ou execução técnica.

### Dependência de apresentação pública — Issue #96

`GET /publico/ordens-servico/proposta`, com `X-OS-Token`, entrega a versão vigente
pendente e `terceirizacoes: [{ id, escopo, prestadorAcordado }]`. A página da #96
deve mostrar cada escopo externo e, quando não nulo, o prestador acordado antes
do aceite. O `POST /publico/ordens-servico/proposta/decisao` envia a
`numeroVersao` exatamente apresentada, `tipo` e `chaveIdempotencia`; não decide
por simples GET. Após substituição material, o link anterior não apresenta nem
autoriza a versão nova; é necessária nova apresentação e manifestação.
Esta árvore contém o contrato HTTP e seus testes, mas não contém a página pública
da #96. A interface interna atual de propostas também não oferece campos para
criar ou mostrar `terceirizacoes`; quando omitido, o backend publica lista vazia.
A adaptação visual deve ser tratada na issue de interface correspondente, sem
atribuir consentimento de terceirização a propostas antigas. O fluxo com
apresentação visual ao cliente permanece dependente da #96 e da verificação
funcional de sua interface.

### Verificações antes de implantar em banco povoado

- Conferir o histórico de migrations e seus checksums com o pacote que será
  implantado. Não editar migrations já aplicadas nem executar reset.
- Ensaiar o pacote completo em cópia descartável com volume representativo e
  dados anonimizados, incluindo OS atribuídas, usuários transferidos, propostas,
  decisões, recibos e ciclos de custódia. Confirmar preservação desses dados.
- Medir o tempo e os locks das alterações em `usuarios` e `ordens_servico`.
  A migration `20261113010000_os_tecnico_terceirizacao` cria unicidade composta,
  FK e índice sem CONCURRENTLY; a `20261113030000_os_tecnico_transferencia`
  remove a unicidade/FK composta e adiciona FK simples. A construção inicial e
  as validações podem bloquear escritas mesmo que a estrutura seja removida
  depois. Definir janela de manutenção e limites de espera/execução compatíveis
  com o ambiente; interromper e investigar locks prolongados antes de repetir.
- Conferir índices e constraints efetivos após o deploy, inclusive a FK simples
  do técnico e a ausência da antiga FK sobre a filial atual. Não substituir
  comandos por CONCURRENTLY dentro das transações existentes: isso exige plano
  específico de implantação e revisão.
- Levantar retornos históricos sem conferência antes de validar a constraint:
  `SELECT count(*) FROM public.ordens_servico_custodia_terceiros WHERE tipo =
  'RETORNO_FILIAL' AND (observacao IS NULL OR btrim(observacao) = '');` Executar
  com credencial administrativa autorizada para não obter contagem parcial por
  RLS. Não preencher conferências fictícias nem reescrever eventos imutáveis.
- A constraint `os_custodia_retorno_conferencia_check` é NOT VALID: protege novas
  inserções, mas não atesta os registros anteriores. Se houver violações,
  registrar a exceção histórica e obter decisão do responsável. Somente quando
  não houver violações, programar `VALIDATE CONSTRAINT` em procedimento aprovado.
- A migration `20261113060000_os_terceirizacao_autorizada` adiciona colunas
  nullable sem backfill e depois default vazio para novas propostas, preservando
  NULL histórico. Ela exige locks DDL nas tabelas de propostas/custódia. A FK
  `os_custodia_proposta_fkey` reutiliza a unicidade existente `(os_id, numero_versao)`;
  conferir o índice dessa chave e o plano de leitura por OS. As constraints novas
  `os_custodia_proposta_fkey` e `os_custodia_vinculo_check` são NOT VALID; levantar
  vínculos órfãos/incompletos antes de uma validação posterior. NULL legado não
  equivale a autorização e não deve ser preenchido retroativamente. Contabilizar
  OS atualmente em terceiro para ensaiar o retorno e OS autorizadas que precisarão
  de nova proposta antes do próximo envio.
- Conferir FORCE RLS, privilégios do runtime, revogação das funções privadas e
  transações de escrita/rollback após o pacote completo, antes de liberar a API.
  Preparar backup/restauração e compatibilidade da versão da aplicação; não
  presumir reversibilidade por remoção de tabelas ou eventos históricos.

Essas verificações são pré-condições de implantação. Os testes locais em banco
vazio não substituem o ensaio de upgrade nem autorizam migrations em produção.

`OrdensServicoService.exigirVersaoVigenteAutorizada(tx, osId, numeroVersao)`
é a porta transacional para a execução/terceirização da S04-10 e para os
participantes posteriores de estoque e retirada. Deve usar o `tx` autorizado
do chamador; a verificação bloqueia a OS e exige versão vigente `AUTORIZADA`.
Taxa de diagnóstico permanece proibida sem autorização prévia persistida.

## Persistência e invariantes

- Migration `20261108010000_ordens_servico_nucleo`: 6 enums, 8 tabelas
  (incluindo `chaves_os`, registro compartilhado de chaves de idempotência),
  RLS FORCE com políticas por perfil/filial/access, runtime INSERT-only nas
  tabelas imutáveis e GRANTs mínimos.
- Trigger `korus_reservar_chave_os()`: mesma chave em recepção e proposta
  (ou entre comandos distintos) falha com 23505/`chaves_os_pkey` — o adaptador
  converte em 409 de domínio, nunca 500.
- Migration complementar `20261109010000_os_autorizacao_versao_vigente` reforça
  a versão mais recente da proposta nas transições protegidas. A publicação
  serializa com a OS e exige estado permitido pela matriz; `vN+1` recoloca a
  OS em `AGUARDANDO_DECISAO` antes da nova publicação.
- Migration `20261109020000_os_runtime_transicoes_itens_imutaveis` restringe
  inicialmente UPDATE runtime da OS ao Administrador da filial ativa e apenas
  à publicação de proposta. A migration `20261113010000_os_tecnico_terceirizacao`
  estende a policy para o OPERACIONAL atribuído e adiciona as transições
  técnicas/custódia auditadas da S04-10. Uma verificação diferida exige recibo
  e evento de publicação da mesma transação para confirmar a mudança de estado.
  Cada versão da proposta só pode nascer como `RASCUNHO` no runtime, recebe seus
  itens e é publicada na mesma transação da OS. O trigger dos itens bloqueia a
  proposta pai antes do INSERT e rejeita itens se ela já foi publicada; UPDATE
  e DELETE de itens não são concedidos ao runtime. A publicação preserva os
  comandos HTTP existentes, sem expor rascunho entre transações.
- Trigger `korus_os_validar_transicao()`: somente `situacao` e
  `motivo_encerramento` são alteráveis; a matriz de transições da S04-01 é
  imposta no banco; estados de execução exigem versão `AUTORIZADA` vigente;
  `AUTORIZADA` exige versão vigente já autorizada por decisão explícita;
  `ENCERRADA` exige motivo (CHECK).
- Custódia é registro próprio da OS (eventos cronológicos append-only) e não
  toca nenhuma tabela de estoque — saldos permanecem intactos.
- Auditoria na mesma transação, projetando apenas estado, tipo de custódia,
  versão do recibo, quantidades e metadados da proposta. Nome, CPF, telefone,
  IMEI, serial, defeito, observações e descrições livres não são copiados para
  o evento. O recibo/registro da OS continua sob RLS com os dados necessários.

## Dependências ainda abertas

- O Documento 02 exige checklist padronizado, mas não enumera itens, condições
  ou versão do padrão. A validação atual cobre estrutura/limites; padronização
  depende de definição funcional, sem presumir valores.
- Fotos opcionais de entrada dependem do contrato de referências, armazenamento
  privado e autorização de acesso em coordenação com S04-16 (#99) e S04-19
  (#84); a conclusão dessas issues não aprova automaticamente o contrato. O
  comando atual rejeita o campo; não há URL pública ou anexo sem provedor definido.

## Contratos internos para as issues seguintes

- **S04-06 (leitura):** `OrdemServicoPublica` (contrato em
  `ordens-servico.repository.ts`) é a projeção segura para listagem/detalhe;
  a leitura deve usar `AuthorizedTenantTransactionExecutor.read` com as mesmas
  políticas RLS. Super Admin sem acesso.
- **S04-07 (UI):** os dois comandos acima são a superfície de escrita; respostas
  `{ ... , repetido }` devem ser tratadas como sucesso idempotente.
- **S04-08 (orçamento versionado/links):** implementado nesta issue. Publicar
  `vN+1` marca `vN` como `SUBSTITUIDA` na mesma transação e revalida a matriz
  (origens `AGUARDANDO_DECISAO`/`AUTORIZADA`/`EM_EXECUCAO`).
- **S04-10 (técnico/terceirização):** transições `RECEBIDA → EM_DIAGNOSTICO`,
  `AUTORIZADA → EM_EXECUCAO` e custódia `SAIDA_TERCEIRO`/`RETORNO_FILIAL`
  (eventos na tabela de custódia) — a atribuição de técnico é pré-condição
  dessa issue.
- **S04-13 (peças):** consumir peças deve ocorrer em `EM_EXECUCAO` com versão
  `AUTORIZADA` vigente, invocando o participante do módulo de estoque na mesma
  transação, sem nunca creditar o aparelho do cliente.
- **S04-14 (retirada/garantia):** `PRONTA_PARA_RETIRADA` ou
  `RECUSADA_AGUARDANDO_RETIRADA` → `ENCERRADA` com motivo, custódia
  `ENTREGA_CLIENTE` e recibo evolutivo.

## Consolidação da fronteira SQL — 10/11/2026

A migration `20261110010000_os_agregados_atomicos` acrescentou validação do
agregado no COMMIT para recepção e publicação v1. A migration
`20261112010000_os_versoes_decisoes_links` estende essa validação para versões
sucessivas, decisões, recibos e auditoria, mantendo a validação anterior.
Nenhuma migração anterior foi reescrita.

### Matriz de escrita da #88 e extensão da #91

Todos os objetos abaixo usam RLS ENABLE + FORCE. `S` é SELECT e `I` é INSERT;
`U(colunas)` significa privilégio apenas nas colunas indicadas. Não há DELETE,
TRUNCATE, REFERENCES ou TRIGGER concedidos ao runtime nas tabelas de OS.
As leituras operacionais são limitadas à empresa/filial autorizada. Ator,
perfil, vínculo, acesso de escrita e filial ativa são revalidados pelas policies.

| Tabela | Privilégios runtime | Pré-condição / proteção | Evidência de teste |
|---|---|---|---|
| `ordens_servico` | S, I, U(situacao, atualizada_em, campos de atribuição técnica) | INSERT só RECEBIDA; agregado inicial obrigatório no COMMIT; atualização de técnico só pelo Administrador; transições técnicas pelo Administrador/técnico atribuído com auditoria | Estados iniciais proibidos; omissões; atribuição/auditoria; acesso técnico e transições |
| `ordens_servico_identificadores` | S, I | Apenas na transação da recepção; FK composta; IMEI válido; máximo 5; snapshot do recibo deve coincidir | Recepção HTTP; acréscimo tardio; isolamento |
| `ordens_servico_checklist_itens` | S, I | Apenas na recepção; 1–50 itens, sequência contínua, limites de texto; snapshot imutável | Ausência no COMMIT; acréscimo tardio; HTTP |
| `ordens_servico_custodia_eventos` | S, I | Apenas RECEBIMENTO_FILIAL na recepção; um evento, mesmo responsável, recibo e auditoria; demais comandos fechados | Entrega prematura, saída, retorno e segundo recebimento negados |
| `ordens_servico_propostas` | S, I, U(situacao) | Administrador ou técnico atribuído; RASCUNHO → AGUARDANDO_DECISAO na mesma transação; versões sucessivas com anterior SUBSTITUIDA; OS elegível, sem taxa; total/itens coerentes | Rascunho incompleto, total divergente, autorização fabricada e concorrência |
| `ordens_servico_proposta_itens` | S, I | Pai bloqueado FOR UPDATE e ainda RASCUNHO; técnico só insere itens na proposta da OS atribuída; publicação do agregado obrigatória | INSERT tardio/concorrente, UPDATE/DELETE negados; total |
| `ordens_servico_recibo_eventos` | S, I | v1 recepção / v2 publicação inicial / versões seguintes e decisões sequenciais; mutação e auditoria da mesma transação; conteúdo confere com os dados | Recibo avulso, adulterado ou ausente; rollback |
| `ordens_servico_custodia_terceiros` | S, I | Contexto de filial; técnico atribuído ou Administrador; saída com proposta vigente autorizada; retorno somente após saída; transição e auditoria correspondentes | Proposta não autorizada, saída/retorno inválidos, isolamento e auditoria |
| `ordens_servico_links_decisao` | Nenhum direto | Emissão/revogação por funções restritas; hash, vínculo composto, 48h e versão vigente | Expiração, revogação, substituição, isolamento |
| `ordens_servico_decisoes` | Nenhum direto | Decisão por funções restritas; uma por proposta, versão vigente e recibo/auditoria atômicos | Concorrência, rollback, autoria |
| `chaves_os` | Nenhum direto | Reserva por trigger privado, chave única entre recepção/proposta por empresa | Replay, colisão entre comandos, rollback |
| `eventos_auditoria` | I | Policy existente + conferência de eventos OS/técnicos no COMMIT; campos exatos, sem dados pessoais/textos livres; estado anterior confere com UPDATE | Auditoria ausente, avulsa, aninhada indevida, estado anterior falso; rollback |

Cliente e dispositivo são snapshots em `ordens_servico`, com identificadores
em tabela própria; não existem tabelas de produto/unidade criadas para custódia.
Versão e situação da proposta ficam em `ordens_servico_propostas`; links e
decisões foram acrescentados pela #91. A atribuição técnica e o rastreio de
custódia/terceirização passam a ser persistidos com vínculo do usuário
operacional à empresa/filial e auditoria da mesma transação. A custódia inicial
`RECEBIMENTO_FILIAL` permanece na tabela original; eventos externos ficam em
`ordens_servico_custodia_terceiros` para preservar o invariante existente do
agregado da recepção.
Nenhuma função privada de escrita/conferência concede EXECUTE ao runtime ou
PUBLIC. O índice parcial de auditoria por entidade OS apoia as conferências.

### Transação e limites de confiança

Os participantes Prisma usam a transação autorizada existente. A data da
custódia inicial é capturada uma vez e compartilhada com o recibo, evitando
que o snapshot e o evento tenham horários diferentes. Falha em qualquer
verificação diferida reverte OS, filhos, chave, recibo e auditoria.

As verificações de mesma transação usam `xmin` e o XID atual, seguindo as
migrações anteriores. O contrato é a transação externa Prisma sem subtransações
de escrita/savepoints; uma subtransação com XID próprio pode ser rejeitada,
sem liberar gravação parcial. Antecipar constraints para IMMEDIATE durante a
montagem também rejeita agregados incompletos; o comando depende de conferência
diferida. Não se deve desativar triggers para integrar novos participantes.

`korus_runtime` é credencial confiável do backend, não identidade de usuário
final. As variáveis `app.current_*` vêm da sessão e do executor autorizado.
RLS verifica vínculos reais; não se alega resistência ao proprietário da
credencial que deliberadamente impersona outro contexto válido. Migrator é
credencial administrativa separada, nunca usada pelo servidor HTTP.

S04-10 foi implementado com atribuição técnica e custódia/terceirização
vinculada ao contexto da filial e à auditoria da mesma transação. A revisão
obrigatória do Moretto sobre autorização e transições permanece pendente e
bloqueia o aceite. S04-14
continua exigindo evolução específica para retirada/garantia e confirmação de
entrega ao cliente; a validação atual não deve ser reaproveitada como permissão
para esses comandos ainda ausentes.

### Aplicação em banco existente

A migração não repara nem apaga dados. Antes de instalar os triggers, bloqueia
escritas nas tabelas envolvidas, confere os agregados existentes e aborta com
ID/categoria caso encontre inconsistência. Agendar janela sem escritas: o
preflight faz varredura e a inclusão da coluna exige lock de tabela. Não foi
medido tempo em base de produção. Dados de fluxos futuros, fora da S04-05,
exigem revisão explícita da migração antes de aplicação.

O preflight preserva o timestamp histórico de recibos anteriores, que podia
diferir em milissegundos do evento de custódia. Novos recibos exigem igualdade.
Antes de deploy, revisar diferenças históricas de timestamps, registros sem
filhos/auditoria e eventos não correspondentes; nenhuma correção de dados reais
é automática. Teste incremental reproduz tanto bloqueio de dados inválidos
previamente confirmados como preservação de recepção/proposta válidas.

Comando consolidado em ambiente descartável:

```sh
cd backend
npm run test:persistence:isolated -- --os-migration-proof --os-regression-proof --regression-proof
```

As opções adicionais testam migração incremental no shadow descartável e a
sensibilidade dos testes à remoção temporária do validador de agregado e do RLS
no banco de teste. As proteções são restauradas e os testes repetidos. As
falhas esperadas da fase mutada não são falhas da implementação protegida.

## Fronteiras funcionais pendentes — propostas para aprovação

### Checklist

Implementado: snapshot de itens com sequência, condição, observação e versão
de **estrutura** (`checklistEstruturaVersao = 1`), fixada pelo servidor e
imutável na recepção. Essa versão não significa aprovação de um catálogo de
itens. Não se aceitam versão ou IDs de catálogo arbitrários no HTTP.

**Proposta de padrão funcional v1, ainda não aprovada:** a equipe deve decidir
quais verificações de recepção serão obrigatórias (por exemplo, aspecto externo,
tela/carcaça, energização sem intervenção técnica e acessórios entregues),
quais condições serão aceitas, quando “não verificável” exige observação e se
existem itens condicionais por tipo de dispositivo. Inspeção técnica com
abertura do aparelho não pode ser delegada ao atendimento pelo checklist.

Proposta de versionamento: catálogo aprovado identificado por código e versão
imutáveis, com códigos estáveis de item/condição e rótulos preservados no snapshot.
Mudança do padrão gera nova versão para recepções futuras, sem reescrever OS
antigas. Falta aprovar catálogo, obrigatoriedade, condições, regras condicionais
e responsável por publicar versões. Até essa decisão, a padronização exigida
por RN-178 permanece **não concluída**; nenhum exemplo acima virou enum no código.

### Fotos e anexos no contrato histórico da recepção (#88)

A abertura por JSON continua independente. Para a associação posterior no detalhe da OS, aplica-se o contrato privado da #66 abaixo.

O campo HTTP continua indisponível: o núcleo rejeita referências arbitrárias
ou URLs como prova de existência/autorização. Não há armazenamento público,
upload nem recuperação de arquivo implementados na #88.

**Contrato mínimo proposto, pendente de aprovação com S04-16 (#99):**

- Associação imutável deve conter empresa, filial, OS, evento de custódia de
  entrada, referência opaca do anexo e, quando aplicável, item do checklist.
- O participante de anexos deve verificar, na mesma transação autorizada, que
  a referência existe, pertence ao mesmo escopo, está pronta para associação e
  pode ser vinculada pelo ator. Um UUID enviado pelo cliente não basta.
- Registrar associação e auditoria mínima sem URL, nome original ou conteúdo
  pessoal; respeitar rollback e repetição idempotente da recepção.
- Upload, confirmação do objeto privado, validação de arquivos e recuperação
  com autorização por objeto pertencem à S04-16; provider, limites, expiração
  e ciclo de vida dependem da decisão de armazenamento da S04-19 (#84).
- Se a integração estiver indisponível ou o objeto não for autorizado, falhar
  sem criar associação parcial. Leitura de metadados por RLS não autoriza
  automaticamente baixar o objeto.

Não se cria tabela/endpoint de anexos antes desse contrato. A conclusão das
issues relacionadas não equivale à aprovação tácita do contrato ausente.
Checklist padronizado e referências de fotos constam do escopo da #88; devem
ser concluídos com decisão da equipe ou ter a fronteira de entrega formalmente
aprovada. Prontidão técnica de segurança não representa aceite funcional integral.


## Recebimentos transacionais de OS — S04-12 / #94

O recebimento usa a versão vigente autorizada ou o saldo exigível após uma
recusa. Uma nova proposta conserva pagamentos e valores já autorizados até a
decisão. Os recebimentos podem continuar após o encerramento da custódia.

### MVP-25A — retorno em garantia e eventos financeiros

- A recepção de retorno usa os campos `osOrigemGarantiaId`,
  `entreganteIdentificacao`, `aparelhoConferido: true` e, quando houver
  divergência, `titularidadeDivergente: true`. A origem deve estar encerrada
  com reparo na mesma empresa e filial. A nova OS mantém o cliente de referência,
  o vínculo ao atendimento anterior e a primeira OS da cadeia.
- O detalhe apresenta `retornoGarantia`, `retornosGarantia` e os eventos
  financeiros autorizados. `garantia.prazoDias` se aplica a conclusões novas.
  O prazo conta em dias corridos, tomando a entrega como dia zero, até o fim
  do último dia em `America/Sao_Paulo`. OS históricas sem prazo estruturado
  têm vigência indeterminável. Vigência na entrada e análise de cobertura
  são registros distintos.
- `POST /garantia/decisao` exige Administrador, diagnóstico iniciado,
  `chaveIdempotencia`, `resultado` (`COBERTA` ou `NEGADA`), `diagnostico`,
  `justificativa` e `servicosCobertos` para cobertura reconhecida. A proposta
  coberta é um orçamento de valor zero que ainda exige aceite do cliente.
- `POST /financeiro/eventos` exige `chaveIdempotencia`, `tipo` e `confirmada: true`.
  Na recepção, `CONSENTIR_DIAGNOSTICO` inclui `valor`, `clienteIdentificacao`
  e `textoApresentado`, e `REVOGAR_DIAGNOSTICO` preserva a autorização anterior
  no histórico. Ambos ficam indisponíveis após início da avaliação.
- Os demais eventos exigem Administrador e `motivo`. `REDUZIR_DIAGNOSTICO`
  define a taxa efetiva e aceita zero para dispensa. `AJUSTAR_VALOR_SERVICO`
  reduz o `valor` da `numeroVersao` informada e mantém a proposta original.
  `DEFINIR_SERVICO_NA_RECUSA` discrimina o devido pelos serviços já autorizados.
- `DEVOLVER_PAGAMENTO` e `RETIFICAR_PAGAMENTO` usam `pagamentoId` e `valor`.
  A devolução efetiva exige `caixaId` aberto da filial, conserva o meio original
  e abate o excedente recebido. A retificação de caixa fechado aparece junto
  ao fechamento original e ajusta a OS, sem saída de caixa. Se uma retificação
  deixar saldo pendente em OS encerrada, exige `confirmaSaldoPendente: true`.
- Os eventos e as movimentações correspondentes são imutáveis e auditados na
  mesma transação. A consulta e a impressão do recibo evolutivo apresentam o
  histórico sem reescrever os recibos anteriores.

Base: /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId.

- POST /pagamentos: body { chaveIdempotencia: UUID, caixaId: UUID,
  numeroVersao: inteiro positivo, meio, valor: string decimal positiva }.
  Meios: DINHEIRO, PIX, CARTAO_DEBITO, CARTAO_CREDITO, confirmados manualmente.
  Administrador ou Operacional da filial ativa; Super Admin e contexto
  consolidado são recusados. Não há gateway, troco ou recebível de cartão.
- GET /pagamentos: histórico dos recebimentos da OS e resumo com valorTotal,
  totalPago e saldoRestante, incluindo pagamentos em caixas já fechados.
  `totalPago` é o recebido líquido e `valorTotal` é o devido. A resposta inclui
  `valorServico`, `taxaDevida`, `valorADevolver`, `limiteServicoRecusa` e
  `pendenteDiscriminacao` quando a recusa exige discriminação administrativa.
  Sem proposta, valorTotal e saldoRestante são null; totalPago é 0.00.
- Resposta POST 201: pagamento { id, osId, caixaId, valor, meio, atorUsuarioId,
  ocorridoEm, propostaId, numeroVersao }, valorTotal, totalPago, saldoRestante,
  repetido. Valores decimais têm duas casas. Datas HTTP seguem ISO 8601,
  conforme os contratos existentes; apresentação usa DD/MM/AAAA.
- Valores maiores que o saldo e versões desatualizadas/sem autorização: 409.
  Caixa fechado ou incompatível: 409; OS não encontrada no escopo: 404;
  entrada inválida: 400; falta de autorização: 403. Erros usam o envelope seguro.
- Sinal e saldo são recebimentos parciais da mesma OS: podem usar caixas
  diferentes e datas diferentes. Não se exige uma quantidade fixa de parcelas.
  O saldo é calculado pelo ledger; não existe coluna duplicada de total recebido.
- A resposta original fica em chaves_caixa, tipo PAGAMENTO_OS, com hash do
  conteúdo normalizado e ator. Replay idêntico retorna a resposta original
  com repetido=true mesmo após fechamento ou nova proposta. Outra identidade,
  valor, OS, versão, método ou caixa com a mesma chave retorna 409.
- A infraestrutura de OS compõe PrismaCaixaTransaction na mesma TransactionClient.
  Ordem dos locks: chave por empresa, linha da OS, linha do caixa. Nenhuma segunda
  transação é aberta. A publicação de proposta usa o mesmo lock da OS.
- Um único caixa_movimentos do tipo PAGAMENTO_OS representa o pagamento e a
  receita de serviço. Fundo/sangria e futura receita de venda não compõem o total
  pago da OS. Movimento, resposta idempotente e evento RECEBER_PAGAMENTO_OS
  (entidade CAIXA_MOVIMENTO) são confirmados juntos. O evento não usa entidade
  ORDEM_SERVICO, preservando a conferência dos recibos de custódia/propostas.
- RLS existente continua forçada; políticas adicionais são restritas a
  PAGAMENTO_OS e à filial autorizada. Fundo, sangria, fechamento e histórico
  geral de caixa continuam administrativos. O participante de caixa agora
  implementa registrarPagamentoOs; não existe rota de pagamento avulso no caixa.
- Constraints diferidas verificam lançamento, versão autorizada, saldo, resposta
  e auditoria na mesma transação. Histórico permanece imutável; falha reverte tudo.
  A nova regra de preço também é reforçada por trigger de inserção de proposta.

Migrações incrementais: 20261113010000_caixa_comando_pagamento_os adiciona o enum;
20261113020000_os_pagamentos_caixa habilita o comando e suas proteções. O enum é
confirmado antes de ser usado, respeitando a exigência do PostgreSQL. Não se
reescrevem migrations aplicadas. A API permanece bloqueada antes da implantação
completa dessas migrations; não há fallback ou pagamento simulado.

Validação local: npm run test:persistence:isolated --
--test-file=./test/ordens-servico.persistence.e2e-spec.ts --test-name=S04-12
(em backend/). A suíte usa PostgreSQL descartável, sem resetar banco existente.

## Peças da OS - S04-13 / #95

Base: /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId.

- POST /pecas: body { chaveIdempotencia: UUID, numeroVersao: inteiro positivo,
  produtoId: UUID, localId: UUID, quantidade: inteiro positivo,
  unidadesIds?: UUID[] }. Campos desconhecidos são recusados.
- Resposta 201: { uso: { id, osId, propostaId, numeroVersao, produtoId, localId,
  quantidade, unidadesIds, movimentoEstoqueId, atorUsuarioId, ocorridoEm },
  repetido }. Replay idêntico com a mesma chave, conteúdo e ator retorna o uso
  original sem nova baixa, movimento ou auditoria; conteúdo ou ator divergente
  retorna 409.
- A OS precisa estar em EM_EXECUCAO e a versão vigente exata precisa estar
  AUTORIZADA. A versão substituída, a OS fora de execução e a ausência de
  autorização retornam 409, sem baixa.
- A peça precisa ser produto PROPRIO_LOJA da mesma empresa/filial, não excluído,
  com saldo disponível no local ativo informado. A disponibilidade é demonstrada
  pelo saldo positivo no local; não há verificação separada de um movimento de
  ENTRADA específico nesta entrega. Produto de outro tenant, inexistente ou de
  outra filial retorna 404; saldo insuficiente, local inativo, produto não
  reconciliado e unidade de outro produto retornam 409.
- A consulta de peças disponíveis reutiliza as rotas existentes de saldos por
  produto/local (`GET /estoque/saldos` e `GET /locais/saldos`). O histórico das
  peças já usadas na OS é consultado por `GET /pecas`.
- Produto QUANTIDADE usa apenas quantidade. Produto UNIDADES exige unidadesIds
  explícitos, com quantidade igual à seleção; a unidade precisa estar no produto,
  no local e na classificação PROPRIO_LOJA.
- A baixa é uma SAIDA do motor de estoque, na mesma transação da OS e da
  auditoria, com localId, classificação PROPRIO_LOJA, quantidade/unidades,
  operacaoVinculadaId = osId e a mesma chave idempotente do uso. O movimento é
  imutável e não há atualização direta de saldo. A chave é compartilhada entre
  uso e movimento e reservada em chaves_os/chaves_estoque; ela não é um registro
  global único entre todos os módulos (o caixa mantém seu próprio registro).
- A conferência de commit valida movimento, OS, proposta vigente, autoria e
  auditoria; a atualização de saldo é responsabilidade do motor de estoque.
  A verificação de mesma transação usa xmin e exige a transação externa sem
  subtransações/savepoints, conforme o contrato geral da OS. O runtime é
  credencial confiável do backend, não uma barreira contra SQL arbitrário
  executado com essa mesma credencial.
- O uso fica em ordens_servico_pecas_utilizadas, vinculado ao movimento por FK
  composta. Trigger diferido confere movimento, OS, proposta vigente, autoria e
  auditoria na mesma transação; falha reverte todos os participantes.
- Auditoria usa entidade ORDEM_SERVICO_PECA e ação CONSUMIR_PECA_OS, sem nome,
  CPF, telefone, IMEI, serial ou texto livre do cliente. O consumo não cria nova
  versão do recibo; o recibo final com as peças efetivamente usadas pertence à
  conclusão da S04-14.
- Nesta entrega, somente ADMINISTRADOR consome peça. A restrição a Administrador
  é temporária e segura até a S04-10 integrar a atribuição do técnico; não se
  simula técnico nem se cria segundo motor de estados. Super Admin e contexto
  consolidado são recusados.
- A migration 20261114010000_os_pecas_utilizadas cria a tabela, FKs, RLS forçada,
  grants mínimos, reserva de chave, unique composto em movimentos_estoque
  (id, empresa_id, filial_id) para a FK do movimento e as conferências de commit.
  Vendas e transferências entre filiais ainda não existem; a concorrência
  relevante hoje é com os movimentos gerais e com as transferências entre
  locais, serializada pelo lock do produto/saldo.

Complemento D13-01–D13-06, aprovado em 13/11/2026:

- `POST /pecas/:usoId/estornos`: `{ chaveIdempotencia: UUID, quantidade: inteiro
  positivo, motivo: string de 1 a 500 caracteres, unidadesIds?: UUID[] }`.
  Unidades são obrigatórias para produto individualizado e devem corresponder à
  quantidade; produto por quantidade não as aceita. Resposta 201:
  `{ estorno: { id, osId, usoId, movimentoSaidaId, quantidade, unidadesIds,
  motivo, atorUsuarioId, ocorridoEm }, conferencia: { apta, inapta, pendente },
  repetido }`. O estorno não altera o consumo ou a saída e não gera entrada.
  Quantidade total estornada e unidades não podem exceder ou repetir as do uso.
  O Administrador da filial ativa pode estornar mesmo um uso de versão histórica
  enquanto a OS está aberta; `PRONTA_PARA_RETIRADA` e `ENCERRADA` bloqueiam novo
  estorno. Não há nova autorização do cliente para essa correção.
- `POST /pecas/estornos/:estornoId/conferencias`: `{ chaveIdempotencia: UUID,
  condicao: APTA | INAPTA, quantidade: inteiro positivo, unidadesIds?: UUID[],
  localId?: UUID, observacao?: string }`. Em `APTA`, `localId` é obrigatório e
  aponta para local ativo da mesma filial; `observacao` é opcional. Em `INAPTA`,
  `observacao` justifica a destinação e é obrigatória; `localId` não é aceito.
  Resposta 201: `{ conferencia: { id, osId, usoId, estornoId, condicao,
  quantidade, unidadesIds, localId, movimentoEntradaId, observacao,
  atorUsuarioId, ocorridoEm }, repetido }`. Apenas `APTA` cria uma nova ENTRADA
  pelo motor de estoque, com `operacaoVinculadaId = estornoId`. O movimento,
  conferência e auditorias são atômicos. `INAPTA` não altera o saldo. Conferências
  parciais são aceitas; a parcela sem destinação permanece pendente. Unidades
  individualizadas não podem ter dupla destinação.
- `GET /pecas?pagina=1&limite=20&limiteHistorico=20`: resposta 200 com
  `{ pagina, limite, limiteHistorico, total, resumo, itens }`. `pagina` (1..100000,
  padrão 1) e `limite` (1..100, padrão 20) paginam os usos da OS; `limiteHistorico`
  (1..100, padrão 20) limita a quantidade de `estornos` carregados por uso e de
  `conferencias` carregadas por estorno, todos ordenados deterministicamente por
  `ocorridoEm ASC, id ASC`. `resumo` traz os totais consolidados da OS inteira
  (`quantidadeUtilizada`, `quantidadeEstornada`, `quantidadeAplicada`,
  `quantidadeDevolvida`, `quantidadeInapta`, `quantidadePendente`), e cada item
  (e cada estorno retornado) traz seus totais consolidados completos
  (`totalEstornos`, `totalConferencias`, `quantidadeEstornada`,
  `quantidadeAplicada`, `quantidadeDevolvida`, `quantidadeInapta`,
  `quantidadePendente`) calculados via agregação SQL no mesmo snapshot
  transacional `READ ONLY`, preservando exatidão mesmo quando o histórico
  aninhado ou a página de usos é truncada. Cada item inclui `uso`, `produto`
  (`{ id, nome }`) e `local` (`{ id, codigo, descricao }`), sem expor chaves de
  idempotência, hashes internos ou dados pessoais do cliente. A leitura é
  restrita a Administrador ou Operacional autorizado para a OS na filial; Super
  Admin e contexto consolidado não acessam. Não modifica dados.
- Semântica de códigos HTTP nas rotas de peças da OS:
  - `400`: formato ou validação sintática de entrada inválida.
  - `403`: contexto da rota não autorizado (Super Admin, contexto consolidado,
    empresa/filial fora do escopo autorizado do ator ou perfil sem permissão no
    comando).
  - `404`: identificador (`osId`, `usoId`, `estornoId`, `produtoId` ou `localId`)
    inexistente ou invisível no contexto da filial já autorizado.
  - `409`: estado da OS ou versão da proposta, quantidade, saldo, unidade física,
    local inativo, reconciliação pendente, chave de idempotência ou concorrência
    incompatíveis.
- Replays idênticos dos comandos retornam 201 e `repetido=true`, sem novo
  registro, movimento ou auditoria. Chave reutilizada por outro ator, conteúdo ou
  alvo retorna 409. Erros seguem o envelope seguro existente.
- As tabelas `ordens_servico_pecas_estornos` e
  `ordens_servico_pecas_conferencias` preservam FKs de empresa e filial, RLS
  forçada, grants apenas de SELECT/INSERT para runtime, validação concorrente de
  quantidade/unidades e auditoria obrigatória na mesma transação. O motor de
  estoque é o único responsável pela reposição de saldo. A migration incremental
  é `20261114020000_os_pecas_correcoes`.
- Guarda de devolução e integridade com o estoque geral
  (`20261114030000_os_pecas_guarda_devolucao`):
  - Unidades físicas (`UNIDADES`) consumidas em OS e ainda não regularizadas por
    conferência `APTA` não podem retornar ao saldo pela API geral de estoque
    (`ENTRADA`, `AJUSTE` positivo ou `POST /estoque/reconciliacao/:produtoId`),
    nem por `OPERACIONAL` nem por `ADMINISTRADOR` (retorna 409).
  - A API geral de estoque rejeita `operacaoVinculadaId` apontando para qualquer
    registro de OS, proposta, uso, estorno ou conferência (inclusive de outra
    filial ou tenant), impedindo falsificação de consumo ou devolução de OS em
    produtos por `UNIDADES` ou `QUANTIDADE`.
  - Triggers diferidos no `COMMIT` (`korus_os_peca_guardar_entrada_runtime` e
    `korus_os_peca_guardar_unidade_runtime`) reforçam no PostgreSQL que toda
    reposição vinculada a estorno exige conferência `APTA` correspondente na
    mesma transação e que nenhuma unidade física com consumo pendente em OS pode
    encerrar a transação posicionada em estoque sem a respectiva conferência
    `APTA`, respeitando a ordem legítima em que o movimento de `ENTRADA` precede
    o `INSERT` da conferência na mesma transação.
- Auditorias: `ORDEM_SERVICO_PECA_ESTORNO`/`ESTORNAR_PECA_OS` e
  `ORDEM_SERVICO_PECA_CONFERENCIA`/`CONFERIR_PECA_OS`; a devolução apta também
  gera a auditoria de ENTRADA do motor de estoque. Eventos incluem vínculos,
  quantidades, unidades e movimento, sem dados pessoais do cliente ou segredos.
- O recibo evolutivo da S04-14 e a interface da S04-15 não integram esta issue.
  O fluxo E2E completo ainda depende da #93 (`S04-10`) para atribuir técnico e
  transitar `AUTORIZADA → EM_EXECUCAO` por comando HTTP próprio:
  1. Integrar a branch da S04-10 com atribuição técnica verificável e comando de
     início de execução.
  2. Atualizar `exigirAdministradorParaPeca` e as policies de INSERT para
     aceitar o técnico atribuído à OS na filial ativa (mantendo bloqueio a
     operadores não atribuídos).
  3. Substituir, nos testes E2E integrados, o preparo direto de `EM_EXECUCAO`
     pelo comando HTTP de início de execução da S04-10.

Validação local: npm run test:persistence:isolated --
--test-file=./test/ordens-servico.persistence.e2e-spec.ts --test-name=S04-13
(em backend/) para o consumo; repetir com `--test-name=D13` para estorno,
conferência e consulta. A suíte usa PostgreSQL descartável, sem resetar banco
existente. `npm run test:persistence:isolated` executa a regressão completa.

### Anexos privados da issue 66

A API privada usa a base `/empresas/:empresaId/filiais/:filialId/ordens-servico/:osId/anexos`. Os IDs da rota são seletores verificados pelos guards e pelo executor transacional. O cliente web usa a base de mesma origem `/api/empresa/ordens-servico/:osId/anexos?filialId=…`, com os sufixos antes da query. O BFF deriva a empresa da sessão e encaminha somente o cookie necessário. A página pública de autorização não inclui evidências.

| Método e sufixo | Entrada | Resposta |
| --- | --- | --- |
| GET na base | Sessão e filial ativa | Itens ativos e operações em andamento. Cada item contém id, etapa, estado, MIME armazenado, tamanho em bytes, `criadoEm` gerado no PostgreSQL e `compressaoComPerdas`. |
| POST na base | Multipart com `arquivo`, `etapa` e `chaveIdempotencia` UUID. `checklistId`, `custodiaId` ou `custodiaTerceiroId` são opcionais. Os dois vínculos de custódia se excluem. | 201 com o item após a ativação ou em repetição idêntica já ativa. 202 para repetição cujo primeiro envio segue pendente. 409 em conflito ou falta de vaga. 410 para a chave de uma operação já encerrada sem anexo ativo. |
| GET `/:id/visualizar` | Sessão autorizada, imagem ativa (PDF retorna 400) | Imagem em streaming, inline, com nome gerado e cabeçalhos privados. O navegador abre em aba própria. |
| GET `/:id/download` | Mesmos requisitos da visualização | Bytes em streaming com Content-Disposition attachment. |
| DELETE `/:id` | JSON com `justificativa` de 1 a 500 caracteres após validação, sem dados pessoais desnecessários | 200 quando a ausência física foi confirmada e a transação concluiu. 202 quando a exclusão física permanece pendente. Repetir a exclusão mantém o primeiro responsável e motivo. |

A etapa aceita `RECEPCAO`, `DIAGNOSTICO`, `TERCEIRIZACAO` ou `ENTREGA`. Cada vínculo opcional deve existir na mesma OS, filial e empresa. Formato inválido retorna 400, tamanho excedido 413, representação segura inviável 422 e limitação de frequência ou concorrência 429. Range recebe 416. HEAD recebe 405 no BFF e no backend, sem transferência ou auditoria de download. Ao perder a resposta do POST, repetir a mesma chave, arquivo, etapa e vínculos. Na resposta 410, a UI descarta a chave encerrada e conserva arquivo e etapa para novo envio explícito. Falha de comunicação R2 retorna 503: "Não foi possível acessar o armazenamento de arquivos. Tente novamente em instantes." O envelope é `{ statusCode, code, message, requestId }`, sem exceções do SDK.

Em OS `ENCERRADA`, administradores e operacionais autorizados continuam listando, visualizando imagens e baixando anexos. POST recebe 409 para todos; exclusão por operacional recebe 403. Administrador da filial pode excluir excepcionalmente com justificativa e respeito à conservação de evidências. Reserva e ativação serializam com o encerramento pelo lock da OS. Upload concluído, exclusão solicitada/concluída e download geram auditoria persistente; visualização de imagem gera log estruturado de acesso, e recusas geram logs de segurança sem conteúdo, tokens ou dados pessoais livres.

#### Operações interrompidas

- Uma reserva `PENDENTE_UPLOAD` nasce antes do PUT. Em falha, o backend tenta marcá-la `LIMPANDO_UPLOAD`. Se perder acesso à sessão ou ao banco, o vencimento de dez minutos permite ao reconciliador assumir o trabalho. Um PUT com resposta incerta jamais fundamenta ativação por si só.
- A cada minuto, o reconciliador obtém até oito operações vencidas usando SKIP LOCKED e uma concessão de cinco minutos. Uma falha deixa a operação para nova tentativa. A limpeza de uploads falhos marca `FALHA_UPLOAD` e libera a vaga. Uma única revisão adicional após dez minutos cobre chegadas tardias de PUT; após remoção e ausência confirmadas, `revisar_em=NULL` encerra a limpeza. Falhas mantêm retentativa, e exclusões têm prioridade. `ATIVO` fica fora dessa fila.
- A exclusão síncrona recebe concessão de cinco minutos para não competir com o reconciliador. Repetições não iniciam outra remoção durante essa concessão. Em `PENDENTE_EXCLUSAO`, a OS preserva os metadados e a vaga enquanto as novas leituras ficam bloqueadas. Após DELETE e confirmação de ausência, o sistema grava `EXCLUIDO` e auditoria na mesma transação. Falha na auditoria mantém a intenção disponível para retentativa.
- Se o provedor ficar indisponível, recuperar a conectividade ou rotacionar a credencial e aguardar o próximo ciclo com o backend habilitado. Conferir o estado na lista da OS e os avisos técnicos de limpeza. Evitar correções manuais de estados ou remoção por prefixo. O registro de exclusão é a evidência lógica permanente da operação enquanto a política de retenção aguarda decisão.

#### Homologação privada do R2

1. Usar bucket **Standard privado**. O responsável autorizou compartilhar `korus-os-production-private` durante desenvolvimento. Configurar UUID v4 exclusivo e estável em `OS_STORAGE_NAMESPACE`, gerado no backend, por exemplo com `node -e "console.log(require('node:crypto').randomUUID())"`. Todas as chaves e a reconciliação ficam restritas a `development/<UUID>/`. Não trocar esse UUID a cada reinício: isso abandona operações do ambiente anterior. Manter desabilitados r2.dev, domínios públicos, lifecycle de objetos ativos e acesso direto do navegador. A conta deve fornecer criptografia nativa em repouso. Usar TLS no endpoint S3. [Controles de acesso público do R2](https://developers.cloudflare.com/r2/buckets/public-buckets/)
2. Criar credencial de leitura/escrita de objetos restrita a esse bucket e ambiente. Injetar no **backend** as variáveis de `.env.example` para endpoint HTTPS da conta, região `auto`, bucket e par de chaves. Para rotacionar, fornecer o novo par ao backend, validar a operação em desenvolvimento e revogar o anterior. O frontend lê apenas o interruptor `OS_ATTACHMENTS_ENABLED`. Guardar os segredos fora do Git, da telemetria e do ambiente do browser. [Tokens do R2](https://developers.cloudflare.com/r2/api/tokens/)
3. Depois de aplicar a migration **no banco descartável ou de desenvolvimento autorizado**, usar `OS_ATTACHMENTS_ENABLED=true` em ambiente local. A ativação com configuração incompleta falha na inicialização. Para provar o adapter contra o prefixo exclusivo de teste, exportar as variáveis de storage ao processo, definir `OS_R2_DEV_TEST=true` e executar `npm test -- src/infraestrutura/object-storage.spec.ts` em `backend/`. O teste aceita o bucket compartilhado autorizado, exige namespace válido e remove somente sua chave exata com conteúdo sintético. Nunca limpar um prefixo inteiro. Sem segregação e credenciais seguras, não executar testes reais. O compartilhamento preserva risco residual no alcance das credenciais; objetos legados sem namespace não são acessados nem removidos automaticamente. [Compatibilidade S3 do R2](https://developers.cloudflare.com/r2/api/s3/api/)
4. Validar com conta operacional e administrador da filial o percurso browser–BFF–Nest–R2. Enviar e baixar exatamente 10.000.000 bytes, conferir a integridade, a auditoria, a inacessibilidade após exclusão e a liberação da vaga. Verificar de forma independente a configuração privada do bucket e a ausência de cache no proxy. Dimensionar Nginx, memória, concorrência, tempos de conexão e proteção distribuída antes de aceitar cargas reais.
5. O transporte BFF local não comprova suporte no ambiente Vercel. A beta publicada para **entrada** de até 20 MiB exige adesão e configuração de memória de 4 GB em runtime compatível. Validar **entrada e saída** no ambiente homologado. Se esse percurso não suportar o teto, usar um proxy de mesma origem que encaminhe exclusivamente os caminhos de anexos ao BFF/Nest fora da Function, preservando cookie HttpOnly, seleção autorizada da filial, Origin exata e streaming. Essa alternativa precisa de validação da topologia e do mapeamento de rotas. Nenhuma configuração de hospedagem foi aplicada. [Vercel, limites de requisições em beta](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib)
6. Produção permanece bloqueada enquanto não forem validados a varredura antimalware de PDFs, recursos do processo nativo, limites distribuídos, contrato, localização e transferência dos dados, retenção e preservação de originais. Registrar expressamente o risco de perda do objeto sem backup de anexos. A consistência do PostgreSQL com o R2 não recupera conteúdo fisicamente perdido.

As decisões de 05/12/2026 não autorizam backup, replicação, restauração ou expurgo automático de anexos. A ausência de backup é risco operacional aceito nesta etapa. A data de criação existente é reutilizada; retenção definitiva e preservação de originais continuam pendentes. Os backups PostgreSQL não foram alterados.
