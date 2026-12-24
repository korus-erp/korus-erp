# Postman — API Korus

## Importação e configuração

Importe `Korus.postman_collection.json` e um dos environments pelo botão **Import** do Postman. Selecione **Korus — Local** no seletor de environment. O template serve para outro ambiente e não contém URL nem credenciais. A collection usa o formato Collection v2.1.

Após atualizar este arquivo, importe novamente a collection corrigida; se o Postman conservar uma cópia antiga, remova essa cópia para evitar abrir as requisições anteriores. As URLs são serializadas com `raw`, `host` e `path`, por exemplo `{{baseUrl}}/auth/login`.

Em `Korus — Local`, `baseUrl` começa em `http://localhost:3000`, porta padrão do backend. Ajuste se `PORT` for diferente. `origin` começa em `http://localhost:3001` apenas como exemplo local: deve coincidir **exatamente** com uma origem configurada em `AUTH_TRUSTED_ORIGINS` no backend. A API exige `Origin` também para login e todas as mutações. Não se deve desativar a proteção. Preencha `email` e `senha` localmente; mantenha senhas e tokens como variáveis sensíveis ou no Postman Vault, e nunca exporte seus valores.

As URLs usam `{{empresaId}}`, `{{filialId}}`, `{{osId}}` e outras variáveis listadas nos environments. Variáveis vazias que não foram capturadas por respostas precisam ser preenchidas com identificadores reais de um ambiente de teste autorizado. Os exemplos `example.invalid` são fictícios. O Postman não valida estado de negócio antes do envio; leia a descrição de cada requisição e execute mutações deliberadamente.

## Sessão e perfis

Execute `POST /auth/login` com e-mail e senha de uma conta habilitada. O sucesso 200 retorna os identificadores de identidade e `Set-Cookie: korus_session=...; HttpOnly`. O Postman guarda e reenvia esse cookie por seu **cookie jar** nativo; não copie o cookie para environment, header ou script. O teste de login confere 200, identidade e cookie, e captura `usuarioId`, `empresaId`, `filialId` e `perfil` somente quando presentes e não nulos. Confirme com `GET /auth/session`. `POST /auth/logout` revoga a sessão e retorna 204.

Há uma sessão vigente por usuário: outro login revoga a anterior. A sessão expira após 15 minutos de inatividade; quando uma rota autenticada devolver 401, faça login novamente e confira `/auth/session`. Super Admin tem acesso às rotas administrativas globais, mas não a dados operacionais de OS. Administrador atua na própria empresa e nas filiais autorizadas; as rotas consolidadas são somente leitura. Operacional atua na filial vinculada; operações técnicas de OS exigem atribuição quando indicado. Guardas, serviços e RLS do backend decidem o acesso, independentemente da collection.

As requisições em **Autorização pública de propostas** e suas cópias no fluxo guiado estão em **No Auth**, com `protocolProfileBehavior.disableCookies: true` (opção **Settings → Disable cookie jar** no Postman). Antes de testar, confirme que essa opção aparece ativada e que o header efetivo não contém `Cookie`. Essa opção impede que o cookie administrativo do mesmo domínio acompanhe a chamada pública. Envie o token público apenas em `X-OS-Token`. A [documentação oficial do Postman](https://learning.postman.com/docs/use/send-requests/response-data/cookies/) descreve o ajuste por requisição.

## Chaves idempotentes

As requisições cujo corpo tem `chaveIdempotencia` incluem um script prévio. Para **cada nova operação lógica**, defina `novaOperacao` como `sim` no environment antes de enviar. O script gera uma UUID com `{{$guid}}`, armazena a chave e muda `novaOperacao` para `nao`. Em repetição ou reconciliação de resultado incerto, reenvie a **mesma requisição**, com o mesmo corpo, sem alterar `novaOperacao`: a mesma chave é preservada. Uma requisição idempotente diferente é ignorada pelo script até você marcar outra nova operação. Não use `{{$guid}}` diretamente no corpo, pois isso geraria outra chave em cada tentativa. A chave é usada pelo servidor para distinguir replay de conflito 409.

Se trocar de environment, gere uma nova chave no environment de destino. Se editar o corpo depois de um resultado incerto, esclareça primeiro o estado no backend antes de iniciar outra operação lógica. A variável `chaveOperacao` é apenas um controle local do script. Não execute a collection inteira pelo Runner em um banco com dados reais: ela contém cadastros, bloqueios, estoque, pagamentos, fechamento e decisões.

## Fluxo guiado — OS e autorização de orçamento

Use um ambiente de teste e uma conta Administrador com acesso de escrita à filial ativa. Abra a pasta **Fluxo guiado — OS e autorização de orçamento** e envie os passos manualmente na ordem indicada:

1. Faça login e consulte a sessão. Para Administrador, `filialId` da sessão é `null`. Liste as filiais ativas no passo 02A, escolha uma filial autorizada e preencha `filialId` manualmente no environment. Confirme o contexto no passo 02B. O `empresaId` vem do login.
2. Marque `novaOperacao=sim` e abra a OS. O sucesso captura `osId`. O exemplo usa CPF de validação e dados fictícios; substitua pelos dados permitidos no seu teste.
3. Consulte o detalhe da OS. Inicie o diagnóstico se o fluxo e o ator exigirem. Se a operação técnica exigir um técnico atribuído, use a rota de atribuição na pasta de OS antes de continuar.
4. Marque `novaOperacao=sim` e publique a proposta. O sucesso captura `propostaId` e `numeroVersao`. Consulte de novo o detalhe para verificar a proposta vigente; não há GET isolado de proposta.
5. Marque `novaOperacao=sim` e emita o link. O primeiro sucesso captura `linkId` e o token público em `osPublicToken` **somente no environment local em uso**. Um replay idempotente pode devolver `token: null`; o script preserva o token anterior nesse caso. Se ele já tiver sido perdido, o backend não o devolve novamente.
6. Consulte a proposta pública com `X-OS-Token`. Confira a versão exata. Para a decisão, marque `novaOperacao=sim` e escolha **10A — Autorizar** ou **10B — Recusar**. São alternativas: a primeira decisão consome o link. A versão enviada é a capturada. Um token vencido, consumido, revogado ou de versão substituída fica indisponível.
7. Consulte novamente o detalhe interno da OS para conferir a situação persistida. O passo 12 espera 404 apenas após consumo, revogação ou substituição. A revogação do passo 13 é um cenário alternativo para um link ainda vigente e não consumido; requer nova chave. O passo 14 testa 401 apenas após logout ou expiração da sessão.

Para testar versão substituída, publique uma proposta materialmente diferente com nova chave, confira a nova versão e tente ler o link anterior. Faça isso apenas com uma OS de teste. Para testar repetição, reenvie a mesma requisição sem marcar `novaOperacao=sim`. Respostas inesperadas fazem os testes falharem; conflitos e indisponibilidade não são classificados como sucesso nas requisições normais.

Após o teste público, limpe `osPublicToken`, `conviteToken`, `recuperacaoToken`, `senha` e `novaSenha` do environment antes de compartilhar ou exportar. Não salve respostas com tokens como exemplos da collection. A leitura pública não consome o link; a decisão pública o consome.

## Minha Conta e anexos privados

- **Minha Conta:** faça login com a conta de teste que será alterada. Use `novoEmail` para uma segunda caixa controlada e preencha `confirmacaoAtual` e `confirmacaoNova` localmente com o par mais recente. Confirmação de e-mail e troca de senha retornam 204 e encerram a sessão. Apague as confirmações e senhas antes de compartilhar ou exportar o environment. [Contrato de Minha Conta](../backend/src/minha-conta/MINHA-CONTA.md)
- **Anexos privados de OS:** use somente um ambiente de teste autorizado com a funcionalidade habilitada e uma OS fictícia. Para enviar, selecione um arquivo sintético no campo multipart `arquivo`, escolha a etapa e aplique a rotina de chave idempotente. O sucesso 201 captura `anexoId`. Para abrir um anexo ativo já existente, preencha `anexoId` a partir da listagem. Escolha `modoAnexo=download` para baixar ou `modoAnexo=visualizar` para abrir uma imagem. Faça a exclusão apenas quando quiser alterar o cenário de teste. [Contrato de anexos](../backend/src/ordens-servico/CONTRATOS.md#anexos-privados-da-issue-66)

## Tema publicado

A collection chama o backend diretamente. No frontend, as rotas `/api/empresa/white-label/publicado` e `/api/empresa/white-label/publicado/:tipo` encaminham o cookie da sessão. A rota `/api/publico/ordens-servico/proposta/logo` encaminha `X-OS-Token`. Ao receber `404` do backend para o favicon, o frontend responde com `302` para a marca padrão do Korus.

## Clientes no orçamento

Em uma filial de teste com ORCAMENTOS, CATALOGO e CLIENTES, execute **Selecionar cliente para orçamento**. Se o documento estiver ausente, execute **Cadastrar cliente** com o mesmo documento. A seleção e o cadastro alimentam `clienteId`. Uma busca sem resultado limpa essa variável.

Em **Orçamentos comerciais**, selecione um produto e confira `produtoId`. Marque `novaOperacao=sim` para **Salvar rascunho**. A resposta define `orcamentoId` e `orcamentoVersao`. Consulte o rascunho antes de editar e confira os itens, pois o PATCH envia a proposta completa.

Para trocar, selecione outro cliente antes de **Editar rascunho**. Para remover, envie `"clienteId": null`. Omitir o campo mantém o vínculo ou cria sem identificação. Cada nova edição requer nova chave. Sem CLIENTES, omita o campo ou remova o vínculo. Um rascunho vinculado retorna `clienteVinculado: true` e `cliente: null` até recuperar o acesso. Os exemplos salvos mostram as variações.

## Emissão de orçamento

Abra **Consultar rascunho** para preencher a validade sugerida e a referência do produto. O exemplo de **Emitir orçamento** considera uma proposta salva com um produto. Use `novaOperacao=sim` uma vez. Em caso de dúvida sobre a resposta, repita o mesmo comando sem modificar os dados nem a chave. A consulta passa a devolver a versão comercial preservada. A emissão dispensa saldo e caixa.

## Revisões de orçamento

Após emitir, execute **Consultar rascunho** para obter a versão técnica atual. Use **Iniciar revisão**, **Consultar revisão** e, se necessário, **Editar rascunho**. Para encerrar a edição sem emitir, preencha a justificativa e confirme em **Descartar revisão**. Para substituir a proposta, consulte novamente a revisão, confira a validade e use **Emitir orçamento**. Cada nova mutação requer `novaOperacao=sim`. Em **Consultar versão**, `orcamentoComercial` identifica a emissão desejada e começa em 1. Uma versão anterior à última aparece como SUBSTITUIDA. Após o cancelamento, todas as emissões aparecem como CANCELADO. As anteriores à última também incluem `substituida: true`.

Em **Cancelar orçamento**, use uma sessão do vendedor original ou do Administrador na filial ativa. Confira os dados em **Consultar rascunho**, copie o número da emissão vigente para `comercialEsperada` (o exemplo usa 2) ou informe `null` para um rascunho. Confirme a ação definitiva e justifique em 1 a 500 caracteres sem dados pessoais. Para repetir, mantenha a chave e as duas versões. Com 409, confira novamente os dados antes de iniciar outra operação.

## Conferência de proposta

Em **Conferir proposta**, use a sessão da filial com ORCAMENTOS, CATALOGO, ESTOQUE e VENDAS_CAIXA. Copie o ID, a versão técnica atual e a comercial da emissão para `orcamentoId`, `orcamentoVersao` e `orcamentoComercial`. A primeira leitura lista impedimentos e opções, sempre com `apta: false`. Para testar a distribuição, acrescente `caixaId` e `distribuicao` conforme o [contrato B01](../backend/src/orcamentos/CONTRATOS.md#b01--conferência-sem-efeitos). Nenhuma leitura cria reserva. Depois de obter `apta: true`, copie as escolhas conferidas para **Converter em venda** e marque `novaOperacao=sim` somente ao iniciar a operação. Preserve o corpo e a chave se precisar repetir. A resposta 201 preenche `vendaId` para consultar a venda.

## Atualização do inventário

O [registro dos campos do inventário](campos-inventario.json) usa a chave `Controller.método`. Mantenha `body` e `query` com as chaves do exemplo principal, inclusive filtros desmarcados. Para exemplos de sucesso em JSON, registre `response` e, nas páginas ou detalhes com itens, `items`. Esses campos são exigidos na documentação do cenário escolhido. Um campo opcional no HTTP continua opcional. Confira a regra no backend antes de alterar o registro. Não regenere o registro às cegas a partir da coleção.

No PATCH de orçamento, `orcamentoVersaoOperacao` guarda a versão lida ao iniciar a operação. Assim, a resposta pode atualizar `orcamentoVersao` sem alterar o corpo de uma repetição. Preserve também os IDs e os demais campos até esclarecer o resultado.

Quando o catálogo mudar, consulte o rascunho e leve a `referencia` vigente de cada produto mantido ao PATCH. A consulta popula `orcamentoReferenciaPreco` para o `produtoId` selecionado nos exemplos. Use `escolhaPreco: "ANTERIOR"` para preservar a captura. Se o prazo venceu, use a sessão de Administrador e informe o motivo comercial em `justificativaPreco`.

1. No PR de cada módulo, confira o contrato e os decorators do controller. Para cada endpoint da API, mantenha um item de inventário na collection e uma linha em [COBERTURA.md](COBERTURA.md). Use no Postman URLs estruturadas com o host `{{baseUrl}}`.
2. Registre método, status, corpo, sessão, `Origin` em mutações e os cenários válidos. Se houver novos parâmetros, declare as variáveis nos dois environments. Mantenha senhas, tokens e códigos de confirmação vazios nos arquivos versionados.
3. Se a interface consumir a rota pelo BFF, confira o mapeamento para a API e execute os testes do handler ou relay e do backend que cobrem a operação. Anote casos em que o BFF muda o caminho, deriva contexto da sessão ou trata um método localmente.
4. Na raiz, após instalar as dependências do backend, execute `node postman/validate-collection.cjs`. O CI do backend executa esse mesmo comando nos PRs. Para comprovar comportamento HTTP real, use as suítes automatizadas com banco descartável ou execute requisições pontuais em homologação autorizada.

Em `backend/`, `npm run postman:validate` executa o validador do CI. `npm run check` começa pela mesma verificação e inclui lint, tipos, testes unitários, E2E e build. Execute a persistência separadamente com Docker. Para reproduzir a jornada da #161, use `npm run test:persistence:isolated -- --test-file=./test/modulos-empresa.persistence.e2e-spec.ts '--test-name=Postman'`.

Ao alterar um contrato, inclusive em serviços ou validadores, mantenha os exemplos de sucesso e suas requisições originais junto da operação. Atualize as verificações específicas em [validate-collection.cjs](validate-collection.cjs), exercite as entradas com os validadores reais em [postman.spec.ts](../backend/test/postman.spec.ts) e compare os exemplos às respostas HTTP na suíte do módulo. Inclua um teste que falhe com a coleção desatualizada. Use dados sintéticos.

## Limites

O inventário confere a presença do corpo declarado, sintaxe JSON, parâmetros nomeados nos decorators, status esperado e presença de testes. Regras definidas em entradas `unknown` exigem cobertura explícita. A verificação detalhada de exemplos cobre Orçamentos, cadastro e seleção de Clientes. Scripts da coleção são inspecionados sem executá-los. O teste Fastify envia os dados sintéticos diretamente à aplicação.

A collection foi comparada estaticamente com controllers e módulos registrados. Execute `node postman/validate-collection.cjs` na raiz, com as dependências do backend já instaladas, para verificar método, URL estruturada e caminho real de todas as requisições, inclusive as cópias do fluxo e os exemplos de resposta. O comando falha se houver URL vazia, rota ausente ou duplicada, variável não definida ou desvio no inventário. Os exemplos e scripts não comprovam integração com um backend/banco em execução. Os códigos padrão seguem decorators `@HttpCode` e comportamento NestJS (`POST` 201, demais métodos 200), com exceções explícitas como login 200, logout 204 e convites 202. Alguns estados e dependências exigem preparo manual: caixa aberto, produto e local elegíveis, proposta vigente e versão correta, revisão de importação CSV ou base de reconciliação. Para SMTP, consulte a configuração antes de salvar ou testar: a resposta fornece `smtpVersao`, e o teste de envio requer configuração válida. Consulte [COBERTURA.md](COBERTURA.md) para todas as rotas.
