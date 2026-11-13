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

Não há histórico artificial de estados, pagamento ou execução técnica.
Nenhuma rota de escrita foi acrescentada. Os erros seguem o formato comum
`{ statusCode, code, message, requestId }` (400/403/404).

Autenticação usa a sessão existente; mutações mantêm a proteção de Origin.
Rotas-base: `/empresas/:empresaId/filiais/:filialId/ordens-servico`. Erros seguem
`{ statusCode, code, message, requestId }`. Recepção: ADMINISTRADOR ou OPERACIONAL
da filial ativa. A publicação com diagnóstico exige ADMINISTRADOR enquanto não
existe atribuição técnica verificável (S04-10). Super Admin não acessa OS.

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

`OrdensServicoService.exigirVersaoVigenteAutorizada(tx, osId, numeroVersao)`
é a porta para S04-10/13/14. O chamador deve invocá-la na **mesma transação**
da execução, terceirização, peça ou retirada, usando o `tx` autorizado; a
verificação bloqueia a OS e exige versão vigente `AUTORIZADA`. Esses comandos
continuam fora desta issue. Taxa de diagnóstico permanece proibida sem
autorização prévia persistida.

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
  A policy de INSERT da proposta fica restrita ao Administrador enquanto a
  atribuição técnica não puder ser comprovada no banco (S04-10).
- Migration `20261109020000_os_runtime_transicoes_itens_imutaveis` restringe
  UPDATE runtime da OS ao Administrador da filial ativa e apenas à transição
  `RECEBIDA`/`EM_DIAGNOSTICO` → `AGUARDANDO_DECISAO` da publicação de proposta.
  As transições técnicas permanecem fechadas até os comandos com atribuição e
  auditoria das S04-10/08/14. Uma verificação diferida exige recibo e evento de
  publicação da mesma transação para confirmar a mudança de estado. A proposta
  cada versão só pode nascer como `RASCUNHO` no runtime, recebe seus itens e é publicada
  na mesma transação da OS. O trigger dos itens bloqueia a proposta pai antes
  do INSERT e rejeita itens se ela já foi publicada; UPDATE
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
| `ordens_servico` | S, I, U(situacao, atualizada_em) | INSERT só RECEBIDA; agregado inicial obrigatório no COMMIT; UPDATE de publicação vN pelo Administrador, com recibo/auditoria correspondentes | Estados iniciais proibidos; omissões; publicação legítima; transições técnicas negadas |
| `ordens_servico_identificadores` | S, I | Apenas na transação da recepção; FK composta; IMEI válido; máximo 5; snapshot do recibo deve coincidir | Recepção HTTP; acréscimo tardio; isolamento |
| `ordens_servico_checklist_itens` | S, I | Apenas na recepção; 1–50 itens, sequência contínua, limites de texto; snapshot imutável | Ausência no COMMIT; acréscimo tardio; HTTP |
| `ordens_servico_custodia_eventos` | S, I | Apenas RECEBIMENTO_FILIAL na recepção; um evento, mesmo responsável, recibo e auditoria; demais comandos fechados | Entrega prematura, saída, retorno e segundo recebimento negados |
| `ordens_servico_propostas` | S, I, U(situacao) | Administrador; RASCUNHO → AGUARDANDO_DECISAO na mesma transação; versões sucessivas com anterior SUBSTITUIDA; OS elegível, sem taxa; total/itens coerentes | Rascunho incompleto, total divergente, autorização fabricada e concorrência |
| `ordens_servico_proposta_itens` | S, I | Pai bloqueado FOR UPDATE e ainda RASCUNHO; publicação do agregado obrigatória | INSERT tardio/concorrente, UPDATE/DELETE negados; total |
| `ordens_servico_recibo_eventos` | S, I | v1 recepção / v2 publicação inicial / versões seguintes e decisões sequenciais; mutação e auditoria da mesma transação; conteúdo confere com os dados | Recibo avulso, adulterado ou ausente; rollback |
| `ordens_servico_links_decisao` | Nenhum direto | Emissão/revogação por funções restritas; hash, vínculo composto, 48h e versão vigente | Expiração, revogação, substituição, isolamento |
| `ordens_servico_decisoes` | Nenhum direto | Decisão por funções restritas; uma por proposta, versão vigente e recibo/auditoria atômicos | Concorrência, rollback, autoria |
| `chaves_os` | Nenhum direto | Reserva por trigger privado, chave única entre recepção/proposta por empresa | Replay, colisão entre comandos, rollback |
| `eventos_auditoria` | I | Policy existente + conferência de eventos ORDEM_SERVICO no COMMIT; campos exatos, sem dados pessoais/textos livres; estado anterior confere com UPDATE | Auditoria ausente, avulsa, aninhada indevida, estado anterior falso; rollback |

Cliente e dispositivo são snapshots em `ordens_servico`, com identificadores
em tabela própria; não existem tabelas de produto/unidade criadas para custódia.
Versão e situação da proposta ficam em `ordens_servico_propostas`; links e
decisões foram acrescentados pela #91. Atribuição técnica continua pendente.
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

S04-10/14 precisam evoluir explicitamente as policies, os comandos e a
conferência do agregado ao habilitar atribuição, terceirização e retirada.
A validação atual não deve ser reaproveitada como permissão para esses comandos
ainda ausentes.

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


## Recebimentos transacionais de OS — S04-12 / #94

Decisão do responsável nesta implementação: receber somente contra a versão
vigente autorizada; preservar pagamentos anteriores na OS quando houver nova
proposta; rejeitar preço inferior ao já pago. Estorno/correção e bloqueio
financeiro da retirada permanecem indisponíveis por ausência de regra aprovada.
Não se atribui aprovação a esses fluxos nem se altera o catálogo normativo.

Base: /empresas/:empresaId/filiais/:filialId/ordens-servico/:osId.

- POST /pagamentos: body { chaveIdempotencia: UUID, caixaId: UUID,
  numeroVersao: inteiro positivo, meio, valor: string decimal positiva }.
  Meios: DINHEIRO, PIX, CARTAO_DEBITO, CARTAO_CREDITO, confirmados manualmente.
  Administrador ou Operacional da filial ativa; Super Admin e contexto
  consolidado são recusados. Não há gateway, troco ou recebível de cartão.
- GET /pagamentos: histórico dos recebimentos da OS e resumo com valorTotal,
  totalPago e saldoRestante, incluindo pagamentos em caixas já fechados.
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
