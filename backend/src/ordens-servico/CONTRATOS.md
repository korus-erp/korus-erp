# Núcleo transacional de OS, recepção, checklist e custódia — Issue #88

Autenticação usa a sessão existente; mutações mantêm a proteção de Origin.
Rotas-base: `/empresas/:empresaId/filiais/:filialId/ordens-servico`. Erros seguem
`{ statusCode, code, message, requestId }`. Perfis: ADMINISTRADOR ou OPERACIONAL
da filial ativa; Super Admin não acessa OS (guard de perfil + RLS).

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

### `POST /:osId/propostas` — registrar diagnóstico e publicar proposta v1

Publica a versão 1 (`AGUARDANDO_DECISAO`) e transita a OS de `RECEBIDA` para
`AGUARDANDO_DECISAO` (matriz S04-01), com recibo versão 2 e auditoria. Retorna
201 com `{ proposta, ordemServicoSituacao, repetido }`.

```json
{
  "chaveIdempotencia": "uuid",
  "tipo": "ORCAMENTO",
  "diagnostico": "Tela trincada; substituição recomendada.",
  "taxaDiagnostico": { "valor": "49.90", "autorizadaPreviamente": true },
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
- `taxaDiagnostico` só é aceita com `autorizadaPreviamente` (RF-160/OS-D06).
- Publicação de segunda versão (mudança material, `SUBSTITUIDA`) pertence à
  S04-08; hoje a segunda tentativa responde 409.
- Replay: compara hash + `osId` + ator; incompatível → 409.

## Persistência e invariantes

- Migration `20261108010000_ordens_servico_nucleo`: 6 enums, 8 tabelas
  (incluindo `chaves_os`, registro compartilhado de chaves de idempotência),
  RLS FORCE com políticas por perfil/filial/access, runtime INSERT-only nas
  tabelas imutáveis e GRANTs mínimos.
- Trigger `korus_reservar_chave_os()`: mesma chave em recepção e proposta
  (ou entre comandos distintos) falha com 23505/`chaves_os_pkey` — o adaptador
  converte em 409 de domínio, nunca 500.
- Trigger `korus_os_validar_transicao()`: somente `situacao` e
  `motivo_encerramento` são alteráveis; a matriz de transições da S04-01 é
  imposta no banco; estados de execução exigem versão `AUTORIZADA` vigente;
  `AUTORIZADA` exige versão em decisão; `ENCERRADA` exige motivo (CHECK).
- Custódia é registro próprio da OS (eventos cronológicos append-only) e não
  toca nenhuma tabela de estoque — saldos permanecem intactos.
- Auditoria na mesma transação, com máscaras: CPF `529******25`, telefone
  `11*******77`, IMEI `***********7518`; serial e demais campos de negócio
  seguem sem máscara. Nunca registrar chave, hash ou identificadores completos
  de cliente fora da tabela protegida.

## Contratos internos para as issues seguintes

- **S04-06 (leitura):** `OrdemServicoPublica` (contrato em
  `ordens-servico.repository.ts`) é a projeção segura para listagem/detalhe;
  a leitura deve usar `AuthorizedTenantTransactionExecutor.read` com as mesmas
  políticas RLS. Super Admin sem acesso.
- **S04-07 (UI):** os dois comandos acima são a superfície de escrita; respostas
  `{ ... , repetido }` devem ser tratadas como sucesso idempotente.
- **S04-08 (orçamento versionado/links):** publicar `vN+1` exige marcar `vN`
  como `SUBSTITUIDA` na mesma transação e revalidar a matriz (origens
  `AGUARDANDO_DECISAO`/`AUTORIZADA`/`EM_EXECUCAO`); os estados `RASCUNHO`,
  `RECUSADA`, `AUTORIZADA` e a mecânica de link pertencem a essa issue.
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
