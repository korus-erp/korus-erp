#!/usr/bin/env node
// Valida a collection exportada contra os controllers registrados pelo AppModule.
// Usa o TypeScript já declarado no backend; não instala dependências.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../backend/node_modules/typescript');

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
  OrcamentosController: { id: 'orcamentoId' },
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
          result.push({ method, route, raw: `{{baseUrl}}${postmanPath}`, controller: name });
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

function run() {
  const bootstrap = fs.readFileSync(path.join(sourceRoot, 'bootstrap.ts'), 'utf8');
  ensure(!/\.setGlobalPrefix\s*\(|\.enableVersioning\s*\(/.test(bootstrap),
    'Bootstrap adicionou prefixo global ou versionamento; revise caminhos esperados');
  visitModule(path.join(sourceRoot, 'app.module.ts'));
  const routes = [...controllers].flatMap(([name, file]) => controllerRoutes(name, file));
  const expected = new Map();
  for (const route of routes) {
    const key = `${route.method} ${route.raw}`;
    ensure(!expected.has(key), `Rota registrada em duplicidade: ${key}`);
    expected.set(key, route);
  }

  const collection = readJson(collectionFile);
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
    ensure(item.event?.some((event) => event.listen === 'test'), `${label}: teste Postman ausente`);
    if (!folder.includes('Fluxo guiado — OS e autorização de orçamento')) {
      inventory.set(key, (inventory.get(key) || 0) + 1);
    }
    for (const response of item.response || []) {
      ensure(response.originalRequest?.method === req.method, `${label}: exemplo com método diferente`);
      verifyUrl(response.originalRequest.url, route.raw, `${label} / exemplo`);
      exampleCount++;
    }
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
  ensure(coverageRows.length === routes.length,
    `COBERTURA.md tem ${coverageRows.length} linhas para ${routes.length} rotas`);
  for (const route of routes) ensure(coverageRows.some((line) =>
    line.startsWith(`| \`${route.controller}\` | \`${route.method}\` | \`${route.route}\` |`)),
  `COBERTURA.md omite ${route.method} ${route.route}`);

  console.log(`Aprovado: ${controllers.size} controllers, ${routes.length} rotas únicas, ${requests.length} requisições, ${exampleCount} exemplos, ${keys[0].size} variáveis.`);
}

try { run(); } catch (error) {
  console.error(`Falha na validação Postman: ${error.message}`);
  process.exitCode = 1;
}
