import { ajustar, decidir, solicitar, editarItem, removerItem } from '../src/vendas/venda.js';
import { entradaConferencia, entradaConversao } from '../src/orcamentos/conferencia.js';
import { filtrosOrcamento } from '../src/orcamentos/filtros.js';
import { comandoCancelamento, comandoRevisao } from '../src/orcamentos/revisao.js';
import { comandoEmissao } from '../src/orcamentos/emissao.js';
import { createRequire } from 'node:module';
import { inventario, preencher } from './postman.fixture.js';
import { comando, paginacao, pesquisa } from '../src/orcamentos/rascunho.js';
import {
  cadastrarCliente,
  camposCliente,
  normalizarDocumentoCliente,
} from '../src/clientes/cliente-dados.js';

const validar = createRequire(import.meta.url)(
  '../../postman/validate-collection.cjs',
) as (colecao: unknown) => void;
it('B04 exige que o detalhe da venda diferencie o adicional da proposta no Postman', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Consultar venda').response[0];
  const detalhe = JSON.parse(exemplo.body);
  delete detalhe.itens[1].origem;
  exemplo.body = JSON.stringify(detalhe);
  expect(() => validar(colecao)).toThrow(/origem/);
});

it.each(['Incluir', 'Alterar', 'Remover'])('B04 exige origem no recibo de %s item da venda', (acao) => {
  const { colecao, obter } = inventario();
  const exemplo = obter(acao + ' item da venda').response[0];
  const recibo = JSON.parse(exemplo.body);
  delete recibo.carrinho.itens[0].origem;
  exemplo.body = JSON.stringify(recibo);
  expect(() => validar(colecao)).toThrow(/origem/);
});

it('valida comandos e exemplos da coleção com as regras reais do backend', () => {
  const { colecao, obter } = inventario();
  validar(colecao);
  const valores = {
    chaveIdempotencia: '11111111-1111-4111-8111-111111111111',
    filialId: 'aaaaaaaa-1111-4111-8111-111111111111',
    caixaId: '77777777-7777-4777-8777-777777777777',
    clienteId: '22222222-2222-4222-8222-222222222222',
    produtoId: '33333333-3333-4333-8333-333333333333',
    vendaVersao: '2',
    localId: '44444444-4444-4444-8444-444444444444',
    orcamentoValidade: '2026-12-31',
    orcamentoVersao: '1',
    orcamentoComercial: '1',
    orcamentoVersaoOperacao: '1',
    orcamentoReferenciaPreco: 'a'.repeat(64),
  };
  const regras: Record<string, (entrada: unknown) => unknown> = {
    'Definir ajuste comercial': (input) => ajustar(valores.produtoId, input),
    'Solicitar aprovação': (input) => solicitar(valores.produtoId, input),
    'Decidir aprovação': (input) => decidir(valores.produtoId, valores.localId, input),
    'Incluir item da venda': (input) =>
      editarItem('55555555-5555-4555-8555-555555555555', input),
    'Alterar item da venda': (input) =>
      editarItem(
        '55555555-5555-4555-8555-555555555555',
        input,
        '66666666-6666-4666-8666-666666666666',
      ),
    'Cadastrar cliente': cadastrarCliente,
    'Selecionar cliente para orçamento': (input) =>
      normalizarDocumentoCliente(camposCliente(input, ['documento']).documento),
    'Selecionar produto do catálogo': pesquisa,
    'Salvar rascunho': (input) => comando(input, false),
    'Editar rascunho': (input) => comando(input, true),
    'Emitir orçamento': comandoEmissao,
    'Conferir proposta': entradaConferencia,
    'Converter em venda': entradaConversao,
    'Cancelar orçamento': comandoCancelamento,
    'Iniciar revisão': (entrada) => comandoRevisao(entrada, 'INICIAR'),
    'Descartar revisão': (entrada) => comandoRevisao(entrada, 'DESCARTAR'),
    'Listar rascunhos': paginacao,
    'Listar orçamentos consolidados': paginacao,
    'Pesquisar orçamentos na filial': (input) => filtrosOrcamento(input, false),
    'Pesquisar orçamentos consolidados': (input) => filtrosOrcamento(input, true),
  };
  const remover = obter('Remover item da venda');
  for (const req of [remover.request, remover.response[0].originalRequest]) {
    const headers = new Headers(
      req.header.map(({ key, value }) => [key, value] as [string, string]),
    );
    expect(() => removerItem(
      '55555555-5555-4555-8555-555555555555',
      '66666666-6666-4666-8666-666666666666',
      preencher(headers.get('Idempotency-Key')!, valores),
      preencher(headers.get('X-Versao-Esperada')!, valores),
    )).not.toThrow();
  }
  for (const [nome, validarEntrada] of Object.entries(regras)) {
    const item = obter(nome);
    for (const req of [
      item.request,
      ...item.response.map((r) => r.originalRequest),
    ]) {
      const input = req.body
        ? JSON.parse(preencher(req.body.raw, valores))
        : Object.fromEntries(req.url.query.map((q) => [q.key, q.value]));
      expect(() => validarEntrada(input), nome).not.toThrow();
    }
  }
});

it('B06 exige confirmação explícita para converter no Postman', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Converter em venda').response[0].originalRequest;
  if (!exemplo.body) throw new Error('Confirmação sem corpo');
  exemplo.body.raw = JSON.stringify({ ...JSON.parse(exemplo.body.raw), confirmado: false });
  expect(() => validar(colecao)).toThrow(/conversão inválida/);
});

it('exige exemplo de distribuição integral apta', () => {
  const { colecao, obter } = inventario();
  const item = obter('Conferir proposta');
  item.response = item.response.slice(0,1);
  expect(() => validar(colecao)).toThrow(/distribuição integral/);
});

it('rejeita conferência apta sem distribuição explícita', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Conferir proposta').response[0];
  exemplo.body = JSON.stringify({ ...JSON.parse(exemplo.body), apta:true });
  expect(() => validar(colecao)).toThrow(/conferência inválida/);
});

it('rejeita exemplo de escrita autorizada na consulta consolidada', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Consultar orçamento consolidado').response[0];
  exemplo.body = JSON.stringify({ ...JSON.parse(exemplo.body), podeCancelar: true });
  expect(() => validar(colecao)).toThrow(/somente leitura/);
});

it('rejeita corpo JSON inválido mesmo quando método e URL continuam iguais', () => {
  const { colecao, obter } = inventario();
  obter('Salvar rascunho').request.body!.raw = '{';
  expect(() => validar(colecao)).toThrow(/Salvar rascunho.*JSON/);
});

it('rejeita um campo obrigatório ausente no comando', () => {
  const { colecao, obter } = inventario();
  obter('Salvar rascunho').request.body!.raw = '{}';
  expect(() => validar(colecao)).toThrow(/Salvar rascunho.*chaveIdempotencia/);
});

it('detecta parâmetro de consulta removido, mesmo opcional', () => {
  const { colecao, obter } = inventario();
  obter('Consultar produto').request.url.query = [];
  expect(() => validar(colecao)).toThrow(/paraVenda/);
});

it('exige o cenário sem cliente', () => {
  const { colecao, obter } = inventario();
  const criar = obter('Salvar rascunho');
  criar.response = criar.response.slice(0, 1);
  expect(() => validar(colecao)).toThrow(/Salvar rascunho.*sem cliente/);
});

it('rejeita um campo pessoal extra no exemplo de seleção', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Selecionar cliente para orçamento').response[0];
  const body = JSON.parse(exemplo.body);
  body.cliente.telefone = '11988887777';
  exemplo.body = JSON.stringify(body);
  expect(() => validar(colecao)).toThrow(/seleção mínima/);
});

it('rejeita parâmetros ausentes de operações fora de Orçamentos', () => {
  const { colecao } = inventario();
  const login = colecao
    .item!.flatMap((g) => g.item ?? [])
    .find((i) => i.name === 'Entrar')!;
  login.request.body!.raw = '{"email":"{{email}}"}';
  expect(() => validar(colecao)).toThrow(/Entrar.*senha/);
});

it('verifica também a estrutura dos itens da página', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Listar rascunhos').response[0];
  const pagina = JSON.parse(exemplo.body);
  delete pagina.itens[0].numero;
  exemplo.body = JSON.stringify(pagina);
  expect(() => validar(colecao)).toThrow(/Listar rascunhos.*numero/);
});

it('exige exemplos de seleção de produto com e sem disponibilidade autorizada', () => {
  const { colecao, obter } = inventario();
  const produtos = obter('Selecionar produto do catálogo');
  produtos.response = produtos.response.filter(
    (r) => r.name !== 'Sem acesso a Estoque',
  );
  expect(() => validar(colecao)).toThrow(
    /Selecionar produto do catálogo.*saldoLivre/,
  );
});

it('exige que o PATCH mantenha a versão original para repetição', () => {
  const { colecao, obter } = inventario();
  const editar = obter('Editar rascunho');
  editar.request.body!.raw = editar.request.body!.raw.replace(
    'orcamentoVersaoOperacao',
    'orcamentoVersao',
  );
  expect(() => validar(colecao)).toThrow(
    /Editar rascunho.*orcamentoVersaoOperacao/,
  );
});

it('exige conferência no detalhe e exemplo de preservação com justificativa', () => {
  const { colecao, obter } = inventario();
  const detalhe = obter('Consultar rascunho').response[0];
  const original = detalhe.body;
  const incompleto = JSON.parse(original);
  delete incompleto.conferenciaPrecos.itens[0].vigente.referencia;
  detalhe.body = JSON.stringify(incompleto);
  expect(() => validar(colecao)).toThrow(/conferência de preços inválida/);
  detalhe.body = original;
  const editar = obter('Editar rascunho');
  editar.response = editar.response.filter(
    (r) => r.name !== 'Autorizar exceção de preço vencido',
  );
  expect(() => validar(colecao)).toThrow(/exceção justificada/);
});

it('exige a versão comercial na resposta de emissão', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Emitir orçamento').response[0];
  const resposta = JSON.parse(exemplo.body);
  delete resposta.versaoComercial;
  exemplo.body = JSON.stringify(resposta);
  expect(() => validar(colecao)).toThrow(/versaoComercial/);
});

it('exige situação substituída no exemplo de histórico', () => {
  const { colecao, obter } = inventario();
  const resposta = obter('Consultar versão').response[0];
  resposta.body = resposta.body.replace('SUBSTITUIDA', 'EMITIDO');
  expect(() => validar(colecao)).toThrow(/versão histórica/);
});

it.each(['Consultar rascunho', 'Consultar versão'])('exige o estado cancelado em %s', (nome) => {
  const { colecao, obter } = inventario();
  const script = obter(nome).event.find((e) => e.listen === 'test')!.script;
  script.exec = script.exec.map((linha) => linha.replaceAll("CANCELADO", "ANTIGO"));
  expect(() => validar(colecao)).toThrow(/CANCELADO/);
});

it('exige exemplo binário privado nas duas rotas de PDF de orçamento', () => {
  for (const nome of [
    'Baixar PDF da versão',
    'Baixar PDF da versão consolidada',
  ]) {
    const { colecao, obter } = inventario();
    const item = obter(nome);
    item.response[0].body = '{}';
    expect(() => validar(colecao)).toThrow(/PDF/);
  }
});

it('B05 exige aprovação no exemplo Postman mesmo dentro do limite', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Definir ajuste comercial').response[0];
  const recibo = JSON.parse(exemplo.body);
  recibo.carrinho.exigeAprovacao = false;
  exemplo.body = JSON.stringify(recibo);
  expect(() => validar(colecao)).toThrow(/divergência/);
});

it('B05 rejeita item da fila sem a versão para decisão', () => {
  const { colecao, obter } = inventario();
  const exemplo = obter('Consultar fila de aprovações').response[0];
  const fila = JSON.parse(exemplo.body);
  delete fila.itens[0].versaoAtual;
  exemplo.body = JSON.stringify(fila);
  expect(() => validar(colecao)).toThrow(/campo ausente: versaoAtual/);
});
