#!/usr/bin/env node
// Valida a collection exportada contra os controllers registrados pelo AppModule.
// Usa o TypeScript já declarado no backend; não instala dependências.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../backend/node_modules/typescript');
const fields = require('./campos-inventario.json');

const project = path.resolve(__dirname, '..');
const sourceRoot = path.join(project, 'backend', 'src');
const collectionFile = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, 'Korus.postman_collection.json');
const environmentFiles = [
  'Korus.Local.postman_environment.json',
  'Korus.Environment-Template.postman_environment.json',
].map((name) => path.join(__dirname, name));
const allowedMethods = new Map([
  ['Get', 'GET'], ['Post', 'POST'], ['Put', 'PUT'], ['Patch', 'PATCH'],
  ['Delete', 'DELETE'], ['Options', 'OPTIONS'], ['Head', 'HEAD'],
]);
const routeVariables = {
  VendasController: { id: 'aprovacaoId' },
  AnexosController: { id: 'anexoId', modo: 'modoAnexo' },
  EmpresasAdministrativasController: { id: 'empresaId' },
  WhiteLabelController: { id: 'empresaId', tipo: 'whiteLabelTipo' },
  PublicacaoController: { tipo: 'whiteLabelTipo' },
  ContasAdministrativasController: { id: 'usuarioId' },
  OperacionaisController: { id: 'usuarioId' },
  CategoriasController: { id: 'categoriaId' },
  ConsultaOrcamentosController: { id: 'orcamentoId', comercial:'orcamentoComercial' },
  OrcamentosController: { id: 'orcamentoId', comercial:'orcamentoComercial' },
  ClientesController: { id: 'clienteId' },
  ClientesConsolidadosController: { id: 'clienteId' },
  ProdutosController: { id: 'produtoId' },
  LocaisController: { id: 'localId' },
  UnidadesFisicasController: { id: 'unidadeId' },
};

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function source(file) {
  const full = path.resolve(file);
  ensure(fs.existsSync(full), `Arquivo de origem ausente: ${full}`);
  return ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true);
}
function decorators(node) {
  return ts.canHaveDecorators(node) ? ts.getDecorators(node) || [] : [];
}
function decorator(node, name) {
  return decorators(node).find((entry) =>
    ts.isCallExpression(entry.expression) &&
    entry.expression.expression.getText() === name);
}
function decoratorPaths(entry, label) {
  ensure(entry && ts.isCallExpression(entry.expression), `Decorator ${label} ausente ou inválido`);
  const argument = entry.expression.arguments[0];
  if (!argument) return [''];
  if (ts.isStringLiteral(argument)) return [argument.text];
  if (ts.isArrayLiteralExpression(argument) && argument.elements.every(ts.isStringLiteral)) {
    return argument.elements.map((value) => value.text);
  }
  throw new Error(`Caminho não literal em ${label}; atualize o validador antes de gerar a collection`);
}
function importMap(ast, file) {
  const result = new Map();
  for (const statement of ast.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings ||
        !ts.isNamedImports(statement.importClause.namedBindings)) continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier.startsWith('.')) continue;
    const target = path.resolve(path.dirname(file), specifier.replace(/\.js$/, '.ts'));
    for (const named of statement.importClause.namedBindings.elements) {
      result.set(named.name.text, target);
    }
  }
  return result;
}
function arrayProperty(object, name) {
  const property = object.properties.find((entry) =>
    ts.isPropertyAssignment(entry) && entry.name.getText() === name);
  if (!property) return [];
  ensure(ts.isArrayLiteralExpression(property.initializer), `${name} não é array literal`);
  return property.initializer.elements.map((entry) => {
    ensure(ts.isIdentifier(entry), `${name} contém entrada indireta: ${entry.getText()}`);
    return entry.text;
  });
}

const controllers = new Map();
const visitedModules = new Set();
function visitModule(file) {
  file = path.resolve(file);
  if (visitedModules.has(file)) return;
  visitedModules.add(file);
  const ast = source(file);
  const imports = importMap(ast, file);
  const moduleClass = ast.statements.find((entry) =>
    ts.isClassDeclaration(entry) && decorator(entry, 'Module'));
  ensure(moduleClass, `@Module não encontrado em ${file}`);
  const moduleArg = decorator(moduleClass, 'Module').expression.arguments[0];
  ensure(ts.isObjectLiteralExpression(moduleArg), `@Module inválido em ${file}`);
  for (const name of arrayProperty(moduleArg, 'controllers')) {
    ensure(imports.has(name), `Controller ${name} não resolvido em ${file}`);
    ensure(!controllers.has(name) || controllers.get(name) === imports.get(name),
      `Controller ${name} registrado em arquivos diferentes`);
    controllers.set(name, imports.get(name));
  }
  for (const name of arrayProperty(moduleArg, 'imports')) {
    ensure(imports.has(name), `Módulo ${name} não resolvido em ${file}`);
    visitModule(imports.get(name));
  }
}

function controllerRoutes(name, file) {
  const ast = source(file);
  const result = [];
  const declaration = ast.statements.find((entry) =>
    ts.isClassDeclaration(entry) && entry.name?.text === name);
  ensure(declaration, `Classe ${name} ausente em ${file}`);
  const bases = decoratorPaths(decorator(declaration, 'Controller'), `${name} @Controller`);
  for (const member of declaration.members) {
    if (!ts.isMethodDeclaration(member)) continue;
    for (const [decoratorName, method] of allowedMethods) {
      const http = decorator(member, decoratorName);
      if (!http) continue;
      for (const base of bases) {
        for (const suffix of decoratorPaths(http, `${name}.${member.name.getText()} @${decoratorName}`)) {
          const route = '/' + [base, suffix].filter(Boolean).join('/');
          const variables = name === 'VendasController' && suffix === ':vendaId/devolucoes/:id/inspecoes'
            ? { id: 'devolucaoId' } : routeVariables[name];
          const postmanPath = route.replace(/:([A-Za-z][A-Za-z0-9]*)/g,
            (_, variable) => `{{${variables?.[variable] ?? variable}}}`);
          const params = (kind) => member.parameters.map((p) => decorator(p, kind)).filter(Boolean)
            .flatMap((entry) => decoratorPaths(entry, kind));
          const status = decorator(member, 'HttpCode')?.expression.arguments[0];
          result.push({ method, route, raw: `{{baseUrl}}${postmanPath}`, controller: name,
            action: member.name.getText(), body: params('Body'), query: params('Query'),
            status: status ? Number(status.getText()) : method === 'POST' ? 201 : 200 });
        }
      }
    }
    ensure(!decorator(member, 'All'), `${name}.${member.name.getText()} usa @All; atualize o validador`);
  }
  return result;
}

function verifyUrl(url, expected, label) {
  ensure(url && typeof url === 'object' && !Array.isArray(url), `${label}: URL ausente ou não estruturada`);
  ensure(typeof url.raw === 'string' && url.raw.trim(), `${label}: raw vazio`);
  ensure(url.raw === expected, `${label}: raw inesperado: ${url.raw}`);
  ensure(Array.isArray(url.host) && url.host.length === 1 && url.host[0] === '{{baseUrl}}',
    `${label}: host precisa ser ["{{baseUrl}}"]`);
  ensure(Array.isArray(url.path), `${label}: path ausente`);
  const reconstructed = '{{baseUrl}}/' + url.path.join('/');
  ensure(reconstructed === expected, `${label}: host/path divergem do raw (${reconstructed})`);
  ensure(!url.query || (Array.isArray(url.query) && url.query.every((entry) =>
    typeof entry.key === 'string' && typeof entry.value === 'string')),
  `${label}: query inválida`);
}

function parseExample(raw, label) {
  try {
    return JSON.parse(raw.replace(/([:\[,]\s*){{[\w$]+}}(?=\s*[,}\]])/g, '$1 1'));
  } catch {
    throw new Error(`${label}: JSON inválido`);
  }
}

function verifyKeys(keys, expected, label) {
  ensure(expected, `${label}: registre os campos em campos-inventario.json`);
  for (const key of expected) ensure(keys.includes(key), `${label}: campo ausente: ${key}`);
  for (const key of keys) ensure(expected.includes(key), `${label}: campo não previsto: ${key}`);
}

function verifyInput(req, route, label, primary = true) {
  const keys = (req.url.query ?? []).map((q) => q.key);
  ensure(new Set(keys).size === keys.length, `${label}: query duplicada`);
  ensure(keys.every((key) => key && (route.query.includes('') || route.query.includes(key))),
    `${label}: query não declarada`);
  for (const key of route.query.filter(Boolean))
    ensure(keys.includes(key), `${label}: query ausente: ${key}`);
  if (primary && (route.query.length || route.fields?.query)) {
    ensure(route.query.length, `${label}: @Query removido`);
    verifyKeys(keys, route.fields?.query, `${label} / query`);
  }
  if (route.body.length || route.fields?.body) {
    const binary = route.controller === 'WhiteLabelController' && route.action === 'enviar';
    ensure(req.body?.mode === (binary ? 'file' : 'raw'), `${label}: corpo ausente ou formato incorreto`);
    ensure(route.body.length, `${label}: @Body removido`);
  }
  if (req.body?.mode === 'raw') {
    const body = parseExample(req.body.raw, label);
    ensure(body && typeof body === 'object' && !Array.isArray(body), `${label}: objeto JSON esperado`);
    if (primary) verifyKeys(Object.keys(body), route.fields?.body, label);
    for (const key of route.body.filter(Boolean))
      ensure(body && Object.hasOwn(body, key), `${label}: campo ausente: ${key}`);
    if (route.controller === 'OrcamentosController' && ['criar', 'editar'].includes(route.action)) {
      ensure(body?.chaveIdempotencia === '{{chaveIdempotencia}}',
        `${label}: use {{chaveIdempotencia}}`);
      ensure(Array.isArray(body.itens) && body.itens.length > 0 &&
        body.itens.every((i) => i?.produtoId && Number.isInteger(i.quantidade) && i.quantidade > 0),
        `${label}: itens exigem produtoId e quantidade`);
      if (route.action === 'editar') ensure(Number.isInteger(body.versaoEsperada) &&
        req.body.raw.includes('{{orcamentoVersaoOperacao}}'), `${label}: use orcamentoVersaoOperacao`);
      ensure(body.clienteId === undefined || body.clienteId === null || body.clienteId === '{{clienteId}}',
        `${label}: clienteId inválido`);
    }
    return body;
  }
}

function verifySelection(cliente, label) {
  if (cliente === null) return;
  ensure(cliente && Object.keys(cliente).sort().join(',') === 'documento,id,nome' &&
    typeof cliente.id === 'string' && (cliente.nome === null || typeof cliente.nome === 'string') &&
    /^(?:\*{3}\.\*{3}\.\*{3}|\*{2}\.\*{3}\.\*{3}\/\*{4})-\d{2}$/.test(cliente.documento),
    `${label}: seleção mínima exige id, nome e documento mascarado`);
}

function verifyExamples(item, route, label) {
  const examples = [];
  for (const example of item.response ?? []) {
    const name = `${label} / ${example.name}`;
    ensure(example.originalRequest?.method === route.method, `${name}: exemplo com método diferente`);
    verifyUrl(example.originalRequest.url, route.raw, name);
    const payload = verifyInput(example.originalRequest, route, name, false);
    ensure(Number.isInteger(example.code), `${name}: status inválido`);
    if (example.code < 200 || example.code >= 300) continue;
    ensure(example.code === route.status, `${name}: exemplo diverge de HTTP ${route.status}`);
    if (example.code === 204) {
      ensure(!example.body, `${name}: HTTP 204 não aceita corpo`);
      continue;
    }
    if (route.action === 'pdf' && route.controller.endsWith('OrcamentosController')) {
      const headers = Object.fromEntries(example.header.map(h => [h.key, h.value]));
      ensure(example.body === null && headers['Content-Type'] === 'application/pdf' &&
        headers['Cache-Control'] === 'private, no-store' && headers['Content-Disposition']?.endsWith('.pdf"'),
        name + ': documente a resposta PDF privada');
      examples.push({ name });
      continue;
    }
    const body = parseExample(example.body, name);
    ensure(body && typeof body === 'object', `${name}: resposta JSON inválida`);
    const documento = route.controller === 'OrcamentosController' && route.action === 'consultar' && body.versaoComercial;
    const contrato = documento ? fields['OrcamentosController.emitir'] : route.fields;
    verifyKeys(Object.keys(body).filter(key => !contrato?.responseOptional?.includes(key)), contrato?.response, name);
    if (contrato.items) {
      ensure(Array.isArray(body.itens) && body.itens.length, `${name}: itens ausentes`);
      for (const row of body.itens) {
        const keys = Object.keys(row).filter(key => !contrato.itemsOptional?.includes(key));
        verifyKeys(keys, contrato.items, name);
      }
    }
    examples.push({ name, payload, response: body });
  }
  if (route.fields?.response) ensure(examples.length, `${label}: exemplo de sucesso ausente`);
  return examples;
}

function verifyContracts(item, route, label, test, input) {
  const examples = verifyExamples(item, route, label);
  if (route.controller === 'VendasController' && ['ajustar', 'solicitar', 'fila', 'decidir'].includes(route.action)) {
    ensure(examples.some(({ response }) => {
      const c = response.carrinho ?? response.itens?.[0]?.fotografia;
      return c?.divergenciaPrecoOrcamento === true && c.exigeAprovacao === true &&
        c.subtotal === '4500.00' && c.ajuste?.valor === '10.00' && c.limite === '10.00' &&
        c.totalLiquido === '4050.00';
    }), label + ': demonstre a aprovação por divergência de preço');
  }
  if (route.controller === 'VendasController' && route.action === 'consultar') {
    ensure(examples.some(({ response }) => response.itens.some(i => i.origem === 'ORCAMENTO') &&
      response.itens.some(i => i.origem === 'ADICIONAL')), label + ': demonstre as duas origens');
  }
  if (route.controller === 'VendasController' && ['incluir', 'editar', 'remover'].includes(route.action)) {
    for (const { response: { carrinho }, name } of examples) {
      ensure(carrinho.itens.some(i => i.origem === 'ORCAMENTO') &&
        carrinho.itens.every(i => ['ORCAMENTO', 'ADICIONAL'].includes(i.origem)), name + ': origem inválida');
      const alvo = carrinho.itens.find(i => i.id === carrinho.itemId);
      ensure(route.action === 'remover' ? !alvo : alvo?.origem === 'ADICIONAL', name + ': confira o adicional');
    }
  }
  const consolidated = route.controller === 'ConsultaOrcamentosController';
  if (consolidated && ['consultar','versao'].includes(route.action)) {
    for (const {name, response} of examples)
      ensure(response.podeCancelar === false && !response.conferenciaPrecos, name + ': somente leitura');
  }
  const budgets = route.controller === 'OrcamentosController' ||
    (consolidated && route.action !== 'consultar');
  const selection = route.controller === 'ClientesController' && route.action === 'selecionar';
  const registration = route.controller === 'ClientesController' && route.action === 'criar';
  if (!budgets && !selection && !registration) return;
  if (budgets && ['consultar', 'versao'].includes(route.action)) {
    ensure(test.includes("'CANCELADO'"), label + ': confira o estado CANCELADO');
  }
  const write = budgets && ['criar', 'editar'].includes(route.action);
  if (write) {
    ensure(input?.clienteId === '{{clienteId}}', `${label}: documente clienteId no comando principal`);
    const before = item.event.find(e => e.listen === 'prerequest')?.script.exec.join('\n');
    ensure(before?.includes('novaOperacao'), `${label}: falta controle de idempotência`);
    if (route.action === 'editar') ensure(before.includes("if (novo) pm.environment.set('orcamentoVersaoOperacao'"),
      `${label}: preserve a versão original na repetição`);
  }
  ensure(examples.length, `${label}: exemplo de sucesso ausente`);
  if (budgets && route.action === 'pdf') {
    ensure(test.includes('%PDF-') && test.includes('no-store'), label + ': valide o PDF privado');
    return;
  }
  if (budgets && route.action === 'conferir') ensure(examples.some(e => e.response.apta), label + ': falta distribuição integral');
  const scenarios = new Set();
  const escolhasPreco = new Set();
  const disponibilidade = new Set();
  for (const { name, payload, response } of examples) {
    if (budgets && route.action === 'consultar' && response.versaoComercial) {
      ensure(['EMITIDO','EXPIRADO','EM_CONVERSAO','CONVERTIDO'].includes(response.estado) && response.validadeAte,
        name + ': versão comercial inválida');
      continue;
    }
    if (budgets && route.action === 'converter') {
      ensure(payload.confirmado === true && payload.chaveIdempotencia === '{{chaveIdempotencia}}' &&
        payload.caixaId && payload.distribuicao?.length && response.vendaId &&
        response.estado === 'EM_ANDAMENTO' && test.includes('no-store') &&
        item.event.some(e => e.listen === 'prerequest' && e.script.exec.join(' ').includes('novaOperacao')),
        name + ': conversão inválida');
      continue;
    }
    if (budgets && route.action === 'conferir') {
      ensure(Number.isInteger(payload.versaoEsperada) && Number.isInteger(payload.comercialEsperada) &&
        test.includes('no-store') && test.includes('entrada.distribuicao'), name + ': conferência inválida');
      if (!payload.distribuicao) {
        ensure(response.apta === false && response.impedimentos.includes('SALDO') &&
          response.itens.some(i => i.quantidade > i.disponivel), name + ': conferência inválida');
      } else {
        ensure(response.apta === true && !response.impedimentos.length &&
          response.caixas.some(c => c.id === payload.caixaId) &&
          response.itens.every(i => payload.distribuicao.filter(d => d.produtoId === i.produtoId)
            .reduce((s, d) => s + d.quantidade, 0) === i.quantidade), name + ': conferência inválida');
      }
      continue;
    }
    if (budgets && route.action === 'cancelar') {
      ensure(response.estado === 'CANCELADO' && Number.isInteger(response.versao) &&
        payload.chaveIdempotencia === '{{chaveIdempotencia}}' && Number.isInteger(payload.versaoEsperada) &&
        (payload.comercialEsperada === null || Number.isInteger(payload.comercialEsperada)) &&
        payload.confirmado === true && payload.justificativa?.trim(), name + ': cancelamento inválido');
      continue;
    }
    if (budgets && ['revisar','descartar'].includes(route.action)) {
      ensure(Number.isInteger(response.versao) && payload.chaveIdempotencia==='{{chaveIdempotencia}}' &&
        Number.isInteger(payload.versaoEsperada) && (route.action!=='descartar' || (payload.confirmado===true && payload.justificativa?.trim())), name + ': comando de revisão inválido');
      continue;
    }
    if (budgets && route.action==='revisao') {
      const preco=response.conferenciaPrecos?.itens[0];
      ensure(response.revisaoAtiva===true && preco?.precoDaProposta===true && preco.precoAnterior==='2600.00' &&
        Number.isFinite(Date.parse(preco.preservarAte)), name + ': preço histórico ausente');
    }
    if (budgets && route.action==='versao') {
      if (response.estado === 'CONVERTIDO') {
        ensure(response.frete === '0.00' && !response.podeCancelar &&
          response.tentativas?.length === 2 && response.tentativas[0].estado === 'ENCERRADA' &&
          response.tentativas[1].estado === 'CONCLUIDA' && response.tentativas[1].situacaoVenda === 'DEVOLVIDA_PARCIAL',
          name + ': histórico de conversão inválido');
      } else ensure(response.estado==='SUBSTITUIDA' && response.versaoComercial>0, name + ': versão histórica inválida');
      continue;
    }
    if (budgets && route.action === 'emitir') {
      ensure(payload.chaveIdempotencia === '{{chaveIdempotencia}}' &&
        Number.isInteger(payload.versaoEsperada) && payload.validade === '{{orcamentoValidade}}' &&
        payload.itens[0].referencia === '{{orcamentoReferenciaPreco}}' &&
        response.versaoComercial > 0 && response.estado === 'EMITIDO' &&
        response.itens.every(i => !Object.hasOwn(i,'saldoLivre') && !Object.hasOwn(i,'produtoId')),
        name + ': emissão inválida');
      continue;
    }
    if (selection || registration) {
      ensure(typeof input?.documento === 'string' && typeof payload?.documento === 'string',
        `${name}: documento ausente`);
      if (selection) {
        ensure(Object.keys(response).join() === 'cliente', `${name}: resposta de seleção inválida`);
        verifySelection(response.cliente, name);
        scenarios.add(response.cliente === null ? 'ausente' : 'encontrado');
      } else ensure(response.id && response.versao, `${name}: cadastro incompleto`);
      continue;
    }
    if (budgets && ['produtos', 'consultar'].includes(route.action)) {
      for (const row of response.itens) {
        const informado = Object.hasOwn(row, 'saldoLivre');
        disponibilidade.add(informado);
        ensure(!informado || row.saldoLivre === null ||
          (Number.isInteger(row.saldoLivre) && row.saldoLivre >= 0), `${name}: saldoLivre inválido`);
        if (route.action === 'consultar') {
          ensure(typeof row.catalogoVigente === 'boolean', `${name}: catalogoVigente inválido`);
          ensure(row.catalogoVigente || !informado, `${name}: saldoLivre de produto excluído`);
        }
      }
    }
    const page = ['listar','pesquisar','produtos'].includes(route.action);
    if (page) ensure(Array.isArray(response.itens) && response.itens.length &&
      ['pagina','limite','total'].every(k => Number.isInteger(response[k])), `${name}: página inválida`);
    if (route.action === 'produtos' && Array.isArray(payload?.produtoIds) &&
      payload.produtoIds.includes('{{produtoId}}')) scenarios.add('produtoIds');
    for (const record of page ? response.itens : [response]) {
      if (route.action === 'produtos') {
        ensure(record.produtoId && record.referencia && record.nome && record.precoUnitario,
          `${name}: produto incompleto`);
        continue;
      }
      ensure(typeof record.clienteVinculado === 'boolean' && !Object.hasOwn(record, 'clienteId') &&
        (record.clienteVinculado || record.cliente === null), `${name}: vínculo inválido`);
      verifySelection(record.cliente, name);
      ensure(record.id && record.versao && record.total && (page || record.itens?.length),
        `${name}: rascunho incompleto`);
      if (route.action === 'consultar') {
        const conferencia = record.conferenciaPrecos;
        ensure(typeof conferencia?.podeAutorizarExcecao === 'boolean' &&
          Array.isArray(conferencia.itens) && conferencia.itens.length === record.itens.length,
          `${name}: conferência de preços ausente`);
        for (const [i, preco] of conferencia.itens.entries()) {
          ensure(preco.produtoId === record.itens[i].produtoId &&
            (preco.vigente !== null) === record.itens[i].catalogoVigente &&
            typeof preco.exigeExcecao === 'boolean' && Number.isFinite(Date.parse(preco.capturadoEm)) &&
            Number.isFinite(Date.parse(preco.preservarAte)) &&
            (preco.vigente === null || (typeof preco.vigente?.precoUnitario === 'string' &&
              /^[a-f0-9]{64}$/.test(preco.vigente?.referencia))),
            `${name}: conferência de preços inválida`);
        }
      }
      if (write) {
        scenarios.add(payload.clienteId);
        if (payload.clienteId) ensure(record.cliente, `${name}: cliente solicitado ausente`);
        if (payload.clienteId === null || (!payload.clienteId && route.action === 'criar'))
          ensure(!record.clienteVinculado, `${name}: vínculo inesperado`);
        if (route.action === 'editar') {
          for (const [i, escolha] of payload.itens.entries()) {
            if (escolha.referencia !== '{{orcamentoReferenciaPreco}}') continue;
            const aplicado = record.itens[i]?.precoUnitario;
            ensure(/^\d+\.\d{2}$/.test(aplicado), `${name}: preço aplicado ausente`);
            if (escolha.escolhaPreco === 'ANTERIOR') {
              escolhasPreco.add(payload.justificativaPreco?.trim() ? 'excecao' : 'anterior');
            } else if (escolha.escolhaPreco === 'VIGENTE') {
              escolhasPreco.add('vigente');
            }
          }
        }
      }
    }
  }
  if (budgets && ['produtos', 'consultar'].includes(route.action))
    ensure(disponibilidade.size === 2 && test.includes('saldoLivre'),
      `${label}: cubra saldoLivre com e sem Estoque autorizado`);
  if (selection) ensure(scenarios.size === 2 && test.includes('cliente.documento'), `${label}: cubra seleção e ausência`);
  if (route.action === 'produtos') ensure(scenarios.has('produtoIds'), `${label}: cubra a conferência por ID`);
  if (write) {
    ensure(scenarios.has('{{clienteId}}') && scenarios.has(undefined),
      `${label}: cubra comandos com e sem clienteId`);
    if (route.action === 'editar') {
      ensure(scenarios.has(null), `${label}: cubra remoção explícita`);
      ensure(escolhasPreco.has('anterior') && escolhasPreco.has('excecao') && escolhasPreco.has('vigente'),
        `${label}: cubra adoção do preço vigente, preservação e exceção justificada`);
      ensure(test.includes('item.precoUnitario'), `${label}: confira os preços aplicados`);
    }
    ensure(test.includes('clienteVinculado') && test.includes('dados.clienteId'), `${label}: teste o vínculo`);
  }
}

function controllerInventory() {
  const bootstrap = fs.readFileSync(path.join(sourceRoot, 'bootstrap.ts'), 'utf8');
  ensure(!/\.setGlobalPrefix\s*\(|\.enableVersioning\s*\(/.test(bootstrap),
    'Bootstrap adicionou prefixo global ou versionamento; revise caminhos esperados');
  visitModule(path.join(sourceRoot, 'app.module.ts'));
  const routes = [...controllers].flatMap(([name, file]) => controllerRoutes(name, file));
  const expected = new Map();
  const operations = new Set();
  for (const route of routes) {
    const operation = route.controller + '.' + route.action;
    route.fields = fields[operation];
    operations.add(operation);
    const key = `${route.method} ${route.raw}`;
    ensure(!expected.has(key), `Rota registrada em duplicidade: ${key}`);
    expected.set(key, route);
  }

  for (const operation of Object.keys(fields)) ensure(operations.has(operation),
    `Remova o contrato obsoleto de campos-inventario.json: ${operation}`);
  return expected;
}

function run(collection) {
  const expected = controllerInventory();
  ensure(collection.info?.schema === 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    'Schema da collection não é v2.1');
  ensure(Array.isArray(collection.item), 'Collection sem itens');
  const requests = [];
  function walk(items, folder = []) {
    for (const item of items) {
      ensure(item && typeof item.name === 'string', 'Item sem nome');
      if (Array.isArray(item.item)) walk(item.item, [...folder, item.name]);
      else {
        ensure(item.request && typeof item.request === 'object', `${item.name}: request ausente`);
        requests.push({ item, folder });
      }
    }
  }
  walk(collection.item);
  const inventory = new Map();
  const requestIds = new Set();
  let exampleCount = 0;
  for (const { item, folder } of requests) {
    const req = item.request;
    const label = [...folder, item.name].join(' / ');
    ensure(typeof req.method === 'string' && req.method, `${label}: método vazio`);
    ensure(item.id && !requestIds.has(item.id), `${label}: id ausente ou duplicado`);
    requestIds.add(item.id);
    ensure(req.url && typeof req.url.raw === 'string' && req.url.raw.trim(),
      `${label}: URL ausente ou vazia`);
    const key = `${req.method} ${req.url.raw}`;
    const route = expected.get(key);
    ensure(route, `${label}: método/caminho inexistente no backend: ${key}`);
    verifyUrl(req.url, route.raw, label);
    const primary = !folder.includes('Fluxo guiado — OS e autorização de orçamento');
    const input = verifyInput(req, route, label, primary);
    ensure(Array.isArray(req.header), `${label}: headers inválidos`);
    ensure(req.auth?.type === 'noauth', `${label}: autenticação inesperada`);
    const headers = new Map(req.header.map((header) => [header.key.toLowerCase(), header.value]));
    ensure(!headers.has('cookie') && !headers.has('authorization'), `${label}: cookie/auth exportável`);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      ensure(headers.get('origin') === '{{origin}}', `${label}: Origin ausente`);
    }
    const publicRoute = route.controller === 'OrdensServicoLinkController';
    ensure(publicRoute === (headers.get('x-os-token') === '{{osPublicToken}}'),
      `${label}: X-OS-Token indevido ou ausente`);
    if (publicRoute) ensure(item.protocolProfileBehavior?.disableCookies === true,
      `${label}: cookie jar público não desabilitado`);
    for (const event of item.event ?? []) {
      const code = event.script.exec.join('\n');
      const script = ts.createSourceFile('postman.js', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
      ensure(!script.parseDiagnostics.length, `${label}: script ${event.listen} inválido`);
    }
    const test = item.event?.find((event) => event.listen === 'test')?.script?.exec?.join('\n');
    ensure(test && /pm\.test\s*\(/.test(test), `${label}: teste Postman ausente`);
    verifyContracts(item, route, label, test, input);
    if (primary) {
      ensure(test.includes(`.status(${route.status})`) ||
        test.includes(`[${route.status},202]).to.include(pm.response.code)`),
        `${label}: teste deve conferir HTTP ${route.status}`);
      inventory.set(key, (inventory.get(key) || 0) + 1);
    }
    exampleCount += item.response?.length ?? 0;
  }
  for (const [key] of expected) ensure(inventory.get(key) === 1,
    `Inventário deve ter uma requisição para ${key}; recebeu ${inventory.get(key) || 0}`);
  ensure(inventory.size === expected.size, 'Inventário possui rotas extras');

  const environments = environmentFiles.map(readJson);
  const keys = environments.map((environment) => {
    ensure(environment._postman_variable_scope === 'environment' && Array.isArray(environment.values),
      `Environment inválido: ${environment.name}`);
    const names = environment.values.map((entry) => entry.key);
    ensure(new Set(names).size === names.length, `${environment.name}: variáveis duplicadas`);
    ensure(environment.values.every((entry) => entry.type !== 'secret' || entry.value === ''),
      `${environment.name}: segredo exportado`);
    return new Set(names);
  });
  ensure(keys[0].size === keys[1].size && [...keys[0]].every((key) => keys[1].has(key)),
    'Environments definem variáveis diferentes');
  const references = [...JSON.stringify(collection).matchAll(/\{\{([^}]+)\}\}/g)].map((match) => match[1]);
  for (const reference of references) ensure(reference === '$guid' || keys[0].has(reference),
    `Variável não definida: ${reference}`);

  const coverage = fs.readFileSync(path.join(__dirname, 'COBERTURA.md'), 'utf8');
  const coverageRows = coverage.split('\n').filter((line) => line.startsWith('| `'));
  ensure(coverageRows.length === expected.size,
    `COBERTURA.md tem ${coverageRows.length} linhas para ${expected.size} rotas`);
  for (const route of expected.values()) ensure(coverageRows.some((line) =>
    line.startsWith(`| \`${route.controller}\` | \`${route.method}\` | \`${route.route}\` |`)),
  `COBERTURA.md omite ${route.method} ${route.route}`);

  return `Aprovado: ${controllers.size} controllers, ${expected.size} rotas únicas, ${requests.length} requisições, ${exampleCount} exemplos, ${keys[0].size} variáveis.`;
}

module.exports = run;
if (require.main === module) try {
  console.log(run(readJson(collectionFile)));
} catch (error) {
  console.error(`Falha na validação Postman: ${error.message}`);
  process.exitCode = 1;
}
