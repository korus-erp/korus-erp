import { entradaConferencia } from '../src/orcamentos/conferencia.js';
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
it('valida comandos e exemplos da coleção com as regras reais do backend', () => {
  const { colecao, obter } = inventario();
  validar(colecao);
  const valores = {
    chaveIdempotencia: '11111111-1111-4111-8111-111111111111',
    filialId: 'aaaaaaaa-1111-4111-8111-111111111111',
    clienteId: '22222222-2222-4222-8222-222222222222',
    produtoId: '33333333-3333-4333-8333-333333333333',
    orcamentoValidade: '2026-12-31',
    orcamentoVersao: '1',
    orcamentoComercial: '1',
    orcamentoVersaoOperacao: '1',
    orcamentoReferenciaPreco: 'a'.repeat(64),
  };
  const regras: Record<string, (entrada: unknown) => unknown> = {
    'Cadastrar cliente': cadastrarCliente,
    'Selecionar cliente para orçamento': (input) =>
      normalizarDocumentoCliente(camposCliente(input, ['documento']).documento),
    'Selecionar produto do catálogo': pesquisa,
    'Salvar rascunho': (input) => comando(input, false),
    'Editar rascunho': (input) => comando(input, true),
    'Emitir orçamento': comandoEmissao,
    'Conferir proposta': entradaConferencia,
    'Cancelar orçamento': comandoCancelamento,
    'Iniciar revisão': (entrada) => comandoRevisao(entrada, 'INICIAR'),
    'Descartar revisão': (entrada) => comandoRevisao(entrada, 'DESCARTAR'),
    'Listar rascunhos': paginacao,
    'Listar orçamentos consolidados': paginacao,
    'Pesquisar orçamentos na filial': (input) => filtrosOrcamento(input, false),
    'Pesquisar orçamentos consolidados': (input) => filtrosOrcamento(input, true),
  };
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
