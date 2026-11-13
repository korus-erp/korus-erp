# Núcleo transacional de OS, recepção, propostas e decisões — Issues #88 e #91

## Leitura de OS — Issue #90

Os quatro GETs abaixo retornam `Cache-Control: no-store`, inclusive nos erros
de autenticação e autorização. Não alteram dados.
Super Admin recebe 403. Administrador e Operacional podem ler uma filial ativa
autorizada; Operacional só lê sua filial vinculada. Apenas Administrador pode
usar as rotas consolidadas, que incluem somente filiais ativas da empresa.

| Rota | Escopo |
| --- | --- |
| `GET /empresas/:empresaId/filiais/:filialId/ordens-servico` | Lista da filial |
| `GET /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId` | Detalhe da filial |
| `GET /empresas/:empresaId/ordens-servico` | Lista consolidada |
| `GET /empresas/:empresaId/ordens-servico/:osId` | Detalhe consolidado |

Listagens aceitam `pagina` (inteiro positivo, padrão 1, máximo 100000),
`limite` (inteiro positivo, padrão 20, máximo 100), `situacao` (um dos estados
oficiais abaixo), `cpf` (CPF completo válido, comparação exata) e `busca`
(texto de 1 a 100 caracteres após aparar espaços; trecho literal sem distinguir
maiúsculas em nome do cliente, marca ou modelo). Somente a lista consolidada
aceita `filialId`, UUID de filial ativa autorizada. Parâmetros desconhecidos,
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
  "custodia": [{ "tipo": "RECEBIMENTO_FILIAL", "observacao": null,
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
da filial ativa. A publicação de proposta aceita ADMINISTRADOR ou OPERACIONAL
atribuído à OS, validada também na transação/RLS. Super Admin não acessa OS.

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
- `taxaDiagnostico` é rejeitada por este comando enquanto não houver evidência
  persistida da autorização do cliente antes da avaliação (RF-160/OS-D06).
  O booleano enviado pelo HTTP não comprova essa anterioridade. A policy de
  INSERT da proposta também rejeita taxa gravada diretamente pelo runtime.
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
| `GET /publico/ordens-servico/proposta` | Nenhum | `propostaId`, `numeroVersao`, `tipo`, `diagnostico`, `itens`, `valorTotal`, `condicoes`, `condicoesGarantia` |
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
| `POST /:osId/custodia/saida-terceiro` | `{ "observacao": "Oficina externa Alfa" }` | `{ evento, ordemServicoSituacao: "EM_TERCEIRO" }` |
| `POST /:osId/custodia/retorno-filial` | `{}` | `{ evento, ordemServicoSituacao: "EM_EXECUCAO" }` |

A atribuição aceita somente OPERACIONAL ativo e habilitado da mesma empresa e
filial. Repetir a atribuição já vigente retorna `repetido: true` sem nova
auditoria; outra atribuição é uma alteração auditada com antes/depois. Tentativas
por não administrador ou para usuário fora do vínculo autorizado são negadas.
No detalhe da OS, `tecnicoUsuarioId`, `tecnicoAtribuidoPor` e
`tecnicoAtribuidoEm` identificam a atribuição vigente; a listagem resumida não
expõe esses dados.

Iniciar diagnóstico aplica a transição central a partir de `RECEBIDA`.
Iniciar execução exige proposta vigente autorizada e transição válida; OS em
`EM_TERCEIRO` deve primeiro registrar o retorno. O envio ao prestador exige
proposta vigente autorizada e OS `AUTORIZADA` ou `EM_EXECUCAO`; retorno somente
é aceito durante `EM_TERCEIRO`. O retorno não autoriza por si só outra proposta
ou altera estoque/caixa.

`observacao` é obrigatória na saída, aparada e limitada a 500 caracteres. É o
campo existente usado para identificar o prestador, não um cadastro de
fornecedores; o retorno recebe `{}`. Eventos externos são append-only e
aparecem na timeline `custodia` do detalhe, ordenados com o recebimento inicial.
O evento e a transição da OS são gravados na mesma transação; falha na auditoria
reverte ambos. Auditorias usam `ORDEM_SERVICO_TECNICO`/
`ORDEM_SERVICO_CUSTODIA`, registram ator, estado/tipo e valores anteriores/
novos quando aplicável, sem copiar a observação do prestador.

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

### Fotos e anexos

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
