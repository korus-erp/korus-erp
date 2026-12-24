# White-label administrativo

A API da #101 implementa a fronteira administrativa da [#76](https://github.com/korus-erp/korus-erp/issues/76). `WhiteLabelCapability` consulta a capacidade vigente na mesma transação administrativa da empresa autorizada. Enquanto `WHITE_LABEL` estiver indisponível, ou se a configuração estiver ausente ou inválida, a consulta exibe White-label desabilitado e as demais operações retornam `403 MODULE_DISABLED`. A tela administrativa e a autenticação mantêm a marca Korus.

## Transporte

- Use `GET /super-admin/empresas/:id/white-label` para obter a revisão atual. Envie `revisao` em JSON para `PATCH /rascunho` e `POST /publicar`.
- Os `PUT /rascunho/logo?revisao=N` e `PUT /rascunho/favicon?revisao=N` recebem bytes de imagem com `Content-Type: image/png` ou `image/webp`, conforme o tipo aceito.
- A prévia usa `GET /preview` e, quando há mídia, `GET /preview/logo?revisao=N` ou `GET /preview/favicon?revisao=N`. A API exige sessão Super Admin, perfil e revisão válida e entrega conteúdo com cache privado desabilitado.
- A publicação confirma a existência dos objetos fora da transação e revalida a revisão ao gravar o estado ativo e a auditoria. A limpeza técnica inicia com o backend quando o storage está configurado. Ela reserva lotes sem referência por prazo no PostgreSQL e confirma a remoção no R2 antes de finalizar o registro. Lotes falhos retornam à fila quando a reserva expira.

## Storage

Configurar no backend `WHITE_LABEL_R2_ENDPOINT`, `WHITE_LABEL_R2_BUCKET`, `WHITE_LABEL_R2_ACCESS_KEY_ID` e `WHITE_LABEL_R2_SECRET_ACCESS_KEY`. Usar bucket privado e credencial próprios com permissão restrita aos objetos de White-label. A configuração é necessária para operações que acessam mídia. A entrega autenticada do tema ao ambiente da empresa, aos documentos e à página externa de OS pertence à #102.

## Consumo da publicação (#102)

- `GET /empresa/white-label/publicado` retorna a empresa da sessão e a versão, o tema visual, os tokens semânticos e a indicação de ativos presentes. A projeção é nula quando a fotografia modular não admite White-label ou quando não há publicação válida. Administrador e Operacional leem a sua própria empresa por sessão revalidada e transação autorizada.
- `GET /empresa/white-label/publicado/:tipo?empresa=…&versao=…` serve logo ou favicon com a capacidade na fotografia modular. A empresa informada deve corresponder à sessão. Uma versão substituída ou uma mídia ausente resulta em indisponibilidade do ativo. A falta da capacidade retorna `403 MODULE_DISABLED`.
- `GET /publico/ordens-servico/proposta` valida o link e consulta a projeção da empresa associada à OS na mesma transação. A configuração vigente da empresa determina se a proposta válida recebe marca. `GET /publico/ordens-servico/proposta/logo?versao=…` revalida o link recebido no cabeçalho `X-OS-Token` e serve somente o logo da versão vigente aplicável.
- As respostas de mídia usam cache privado desabilitado. Chaves de armazenamento, referências de rascunho e credenciais ficam restritas ao servidor. O botão de impressão consulta a publicação vigente antes de emitir cada comprovante. Uma referência publicada inválida resulta em projeção nula, com a marca padrão Korus na apresentação.

## Decisões de entrega da #140

- **Disponibilidade no catálogo.** Uma migração incremental deve definir `disponivel=true` para `WHITE_LABEL` em `modulos_catalogo` e manter `padrao_habilitado=false`. Em um banco recém-migrado, o Super Admin deve poder habilitar o módulo para uma empresa pelo controle existente, com auditoria. A habilitação se aplica às novas sessões daquela empresa conforme o MOD-01.
- **Aceite de mídia.** Usar um bucket R2 privado e dedicado a White-label no ambiente de teste. Validar upload de mídia sintética, leitura autorizada e limpeza de objetos sem referência.

### Tema para documentos

Depois de autorizar o documento, use o contexto de leitura da sessão em `PublicacaoService.consultar(contexto)`. Projete `versao`, `tema.nome` e os tokens necessários ao documento. Quando `temLogo` estiver ativo, use `PublicacaoService.abrir(contexto, contexto.empresaId, 'logo', versao)` e entregue ao renderizador somente o conteúdo da imagem e seu MIME.

Use a marca padrão Korus para tema ausente ou inválido. Se um tema válido omitir o logo opcional, use o logo Korus junto ao restante do tema publicado. Se a leitura do logo publicado falhar, use a marca Korus integralmente. Impressão e reimpressão consultam o tema vigente aplicável. Um PDF já exportado conserva a aparência da geração original. A geração e o download do PDF de orçamento são responsabilidade da [#141](https://github.com/korus-erp/korus-erp/issues/141).
