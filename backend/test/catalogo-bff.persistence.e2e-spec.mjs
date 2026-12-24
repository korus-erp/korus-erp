import { relayClientes } from '../../frontend/src/features/empresa/clientes/services/clientes-relay.ts';
import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';
import { Readable } from 'node:stream';
import { PDFDocument } from 'pdf-lib';
import { ObjectStorage } from '../src/infraestrutura/object-storage.js';
import { configurarAnexosHttp } from '../src/ordens-servico/anexos/anexos-http.js';
import { relayAnexos } from '../../frontend/src/features/empresa/ordens-servico/services/anexos-relay.ts';
import { relayOs } from '../../frontend/src/features/empresa/ordens-servico/services/os-relay.ts';
import { abrirOs, listarPecas, publicarProposta } from '../../frontend/src/features/empresa/ordens-servico/services/os-http.ts';
import { executarComando } from '../../frontend/src/features/empresa/ordens-servico/services/operacao-http.ts';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync, rmSync } from 'node:fs';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { relayLogin as actualRelayLogin } from '../../frontend/src/features/session/services/login-relay.ts';
import { relayOperacionais } from '../../frontend/src/features/empresa/usuarios/services/operacionais-relay.ts';
import { listarOperacionais, consultarOperacional, salvarOperacional, transferirOperacional, solicitarConviteOperacional } from '../../frontend/src/features/empresa/usuarios/services/operacionais-http.ts';
import { relayEstoque } from '../../frontend/src/features/empresa/estoque/services/estoque-relay.ts';
import { estoqueRequest } from '../../frontend/src/features/empresa/estoque/services/estoque-http.ts';
import { relayCatalogoItem } from '../../frontend/src/features/empresa/produtos/services/catalogo-actions-relay.ts';
import { relayProdutos } from '../../frontend/src/features/empresa/produtos/services/catalogo-relay.ts';
import { relayImportacao } from '../../frontend/src/features/empresa/produtos/services/importacao-relay.ts';
import { importarCsv } from '../../frontend/src/features/empresa/produtos/services/importacao-service.ts';
import {
  relayCriarCategoria,
  relayEditarCategoria,
  relayListaCategorias,
} from '../../frontend/src/features/empresa/categorias/services/categoria-relay.ts';
import {
  criarCategoria,
  editarCategoria,
  listarCategoriasPage,
  CategoriaRequestError,
} from '../../frontend/src/features/empresa/categorias/services/categoria-service.ts';
import {
  salvarProduto,
  registrarUnidade,
  consultarUnidade,
  listarUnidades,
  excluirProduto,
} from '../../frontend/src/features/empresa/produtos/services/catalogo-actions-service.ts';
import {
  listarProdutos,
  CatalogoRequestError,
} from '../../frontend/src/features/empresa/produtos/services/catalogo-service.ts';
const origin = process.env.KORUS_BROWSER_ORIGIN ?? 'http://localhost:3000';
const relayLogin = (request, url) => {
  request.headers.set('x-korus-local-ip', '127.0.0.1');
  request.headers.set('x-korus-local-secret', process.env.BFF_PROXY_SECRET);
  return actualRelayLogin(request, url, fetch, 5000, { NODE_ENV:'test',BFF_IP_SOURCE:'local-proxy',BFF_PROXY_SECRET:process.env.BFF_PROXY_SECRET });
};
const browserFile = new URL('../../.catalogo-browser.log', import.meta.url);
const browserDone = new URL(
  '../../.catalogo-browser.done.log',
  import.meta.url,
);
describe('catálogo: serviços frontend → BFF → HTTP real → PostgreSQL/RLS', () => {
  let app;
  let database;
  let pool;
  let backendUrl;
  let empresaId;
  let filialId;
  let segundaFilialId;
  let outraEmpresaId;
  let outraFilialId;
  const suffix = randomUUID();
  const cookies = new Map();
  const objetosDeTeste = new Map();
  const storageSintetico = {
    enabled: true,
    async putObject(key, bytes) { objetosDeTeste.set(key, bytes); return '"teste"'; },
    async headObject(key) { return objetosDeTeste.get(key)?.length ?? null; },
    async getObject(key, etag) {
      if (etag !== '"teste"' || !objetosDeTeste.has(key)) throw new Error('Objeto divergente');
      return Readable.from([objetosDeTeste.get(key)]);
    },
    async deleteObject(key) { objetosDeTeste.delete(key); },
  };
  const emails = {
    ADMINISTRADOR: `admin-${suffix}@example.test`,
    OPERACIONAL: `operacional-${suffix}@example.test`,
    SUPER_ADMIN: `super-${suffix}@example.test`,
  };
  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('Banco descartável obrigatório.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    // Mesmo isolamento das demais suítes: o runner exige banco descartável.
    await limparBancoDePersistencia(database);
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ObjectStorage).useValue(storageSintetico)
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = module.createNestApplication(new FastifyAdapter(), { logger: false });
    await configureAuthHttp(app, config);
    await configurarAnexosHttp(app);
    await app.listen(0, '127.0.0.1');
    backendUrl = await app.getUrl();
    async function tenant(nomes) {
      return database.$transaction(async (tx) => {
        const empresa = await tx.empresa.create({
          data: cadastroPersistidoParaTeste(),
        });
        await tx.empresaModulo.update({
          where: { empresaId_codigo: { empresaId: empresa.id, codigo: 'ORDENS_SERVICO' } },
          data: { habilitado: true },
        });
        const filiais = [];
        for (const [index, nome] of nomes.entries())
          filiais.push(
            await tx.filial.create({
              data: {
                empresaId: empresa.id,
                nome,
                cnpj:
                  index === 0
                    ? empresa.cnpj
                    : `${empresa.cnpj.slice(0, 8)}000002`,
                endereco: 'Rua teste',
                contato: 'Teste',
                ativa: true,
              },
            }),
          );
        return { empresa, filiais };
      });
    }
    const a = await tenant(['Centro BFF', 'Norte BFF']);
    const b = await tenant(['Outra empresa BFF']);
    empresaId = a.empresa.id;
    filialId = a.filiais[0].id;
    segundaFilialId = a.filiais[1].id;
    outraEmpresaId = b.empresa.id;
    outraFilialId = b.filiais[0].id;
    const senhaHash = await criarHashDeSenha('senha-de-teste');
    for (const perfil of ['ADMINISTRADOR', 'OPERACIONAL', 'SUPER_ADMIN'])
      await database.usuario.create({
        data: {
          nome: `Teste ${perfil}`,
          email: emails[perfil],
          perfil,
          empresaId: perfil === 'SUPER_ADMIN' ? null : empresaId,
          filialId: perfil === 'OPERACIONAL' ? filialId : null,
          estado: 'ATIVA',
          habilitada: true,
          credencial: { create: { senhaHash } },
        },
      });
  });
  afterAll(async () => {
    if (process.env.KORUS_BROWSER_SMOKE === '1') {
      rmSync(browserFile, { force: true });
      rmSync(browserDone, { force: true });
    }
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
  });
  async function session(perfil) {
    const login = await relayLogin(
      new Request(`${origin}/api/auth/login`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emails[perfil],
          senha: 'senha-de-teste',
        }),
      }),
      backendUrl,
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    cookies.set(perfil, cookie);
    // Somente o transporte do navegador é adaptado; serviços, BFF, guards,
    // transações, auditoria e banco são as implementações reais.
    return async (input, init) => {
      const request = new Request(new URL(String(input), origin), {
        ...init,
        headers: { ...init?.headers, Cookie: cookie, Origin: origin },
      });
      const parts = new URL(request.url).pathname.split('/');
      if (parts[3] === 'ordens-servico') {
        const [, , , , osId, recurso, referencia, acao] = parts;
        if (!osId) return relayOs(request, backendUrl, { kind: 'lista' });
        if (recurso === 'propostas') return relayOs(request, backendUrl, { kind: 'proposta', osId });
        if (recurso === 'pecas') {
          if (acao === 'estornos') return relayOs(request, backendUrl, { kind: 'correcao-peca', osId, comando: 'estorno-peca', referenciaId: referencia });
          if (parts[8] === 'conferencias') return relayOs(request, backendUrl, { kind: 'correcao-peca', osId, comando: 'conferencia-peca', referenciaId: acao });
          if (request.method === 'GET') return relayOs(request, backendUrl, { kind: 'pecas', osId });
        }
        return relayOs(request, backendUrl, { kind: 'comando', osId, comando: parts.slice(5).join('/') });
      }
      if (parts[5] === 'usuarios') return relayOperacionais(request, backendUrl, { empresaId: parts[4], filialId: null });
      if (parts[7] === 'usuarios') return relayOperacionais(request, backendUrl, {
        empresaId: parts[4], filialId: parts[6], usuarioId: parts[8], acao: parts[9],
      });
      if (parts[3] === 'estoque')
        return relayEstoque(request, parts.slice(4), backendUrl);
      const empresa = parts[4];
      const filial = parts[6];
      const recurso = parts[7];
      if (parts[5] === 'clientes') return relayClientes(request, backendUrl, { empresaId: empresa, recurso: parts.slice(6) });
      if (recurso === 'clientes') return relayClientes(request, backendUrl, { empresaId: empresa, filialId: filial, recurso: parts.slice(8) });
      const id = parts[8];
      if (recurso === 'produtos' && (id === 'importacao' || id === 'exportar'))
        return relayImportacao(request, backendUrl, empresa, filial, id === 'exportar' ? 'exportar' : parts[9]);
      if (recurso === 'categorias') {
        if (request.method === 'POST')
          return relayCriarCategoria(request, backendUrl, empresa, filial);
        if (request.method === 'PATCH')
          return relayEditarCategoria(request, backendUrl, empresa, filial, id);
        return relayListaCategorias(request, backendUrl, empresa, filial);
      }
      if (recurso === 'produtos' && request.method === 'GET' && !id)
        return relayProdutos(request, backendUrl, empresa, filial);
      return relayCatalogoItem(request, backendUrl, {
        empresaId: empresa,
        filialId: filial,
        recurso: recurso,
        id,
      });
    };
  }
  const query = (filial) => ({
    filialId: filial,
    busca: '',
    categoriaId: '',
    condicao: '',
    pagina: 1,
    limite: 20,
  });
  it('cadastra e localiza o mesmo CPF pelo BFF real com endereço e bairro', async () => {
    const browser = await session('OPERACIONAL');
    const body = {
      documento: '529.982.247-25', nome: 'Cliente BFF', telefone: null,
      endereco: { cep: '01310-100', logradouro: 'Avenida Paulista', numero: null,
        complemento: null, bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP' },
    };
    const url = `/api/empresa/empresas/${empresaId}/filiais/${filialId}/clientes`;
    const cadastrado = await browser(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(cadastrado.status).toBe(201);
    const cliente = await cadastrado.json();
    const resposta = await browser(url + '/busca', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documento: body.documento }),
    });
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('Cache-Control')).toBe('no-store');
    expect(await resposta.json()).toMatchObject({ cliente: { id: cliente.id, endereco: { bairro: 'Bela Vista' } } });
    const selecionado = await browser(url + '/selecao', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documento: body.documento }),
    });
    expect(await selecionado.json()).toEqual({ cliente: { id: cliente.id, nome: 'Cliente BFF', documento: '***.***.***-25' } });
  });

  it('anexos: transporta 10.000.000 bytes pelo relay e pelo HTTP real com cookie HttpOnly', async () => {
    vi.stubEnv('OS_ATTACHMENTS_ENABLED','true');
    await session('OPERACIONAL');
    const cookie = cookies.get('OPERACIONAL');
    const criar = await fetch(
      backendUrl +
        '/empresas/' +
        empresaId +
        '/filiais/' +
        filialId +
        '/ordens-servico',
      {
        method: 'POST',
        headers: { cookie, origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chaveIdempotencia: randomUUID(),
          cliente: {
            cpf: '52998224725',
            nome: 'Cliente teste',
            telefone: '11988887777',
          },
          aparelho: {
            marca: 'Marca',
            identificadores: [{ tipo: 'IMEI', valor: '490154203237518' }],
          },
          defeitoRelatado: 'Tela',
          checklist: [{ item: 'Tela', condicao: 'Trincada' }],
        }),
      },
    );
    expect(criar.status).toBe(201);
    const osId = (await criar.json()).ordemServico.id;
    const doc = await PDFDocument.create();
    doc.addPage();
    const bytes = Buffer.from(await doc.save()),
      pos = bytes.lastIndexOf('startxref');
    const exact = Buffer.concat([
      bytes.subarray(0, pos),
      Buffer.alloc(10_000_000 - bytes.length, 32),
      bytes.subarray(pos),
    ]);
    const form = new FormData();
    form.set('etapa', 'RECEPCAO');
    form.set('chaveIdempotencia', randomUUID());
    form.set(
      'arquivo',
      new Blob([exact], { type: 'application/pdf' }),
      'arquivo.pdf',
    );
    const multipart = new Response(form),
      body = await multipart.arrayBuffer();
    const path =
      origin +
      '/api/empresa/ordens-servico/' +
      osId +
      '/anexos?filialId=' +
      filialId;
    const envio = await relayAnexos(
      new Request(path, {
        method: 'POST',
        headers: {
          cookie,
          origin,
          'content-type': multipart.headers.get('content-type'),
          'content-length': String(body.byteLength),
        },
        body,
      }),
      backendUrl,
      osId,
      [],
    );
    expect(envio.status).toBe(201);
    const { id } = await envio.json();
    const download = await relayAnexos(
      new Request(path, { headers: { cookie } }),
      backendUrl,
      osId,
      [id, 'download'],
    );
    expect(download.status).toBe(200);
    expect(download.headers.get('cache-control')).toContain('no-store');
    expect(Buffer.from(await download.arrayBuffer()).equals(exact)).toBe(true);
    const exclusao = await relayAnexos(
      new Request(path, {
        method: 'DELETE',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify({ justificativa: 'Fim do teste de transporte' }),
      }),
      backendUrl,
      osId,
      [id],
    );
    expect(exclusao.status).toBe(200);
    expect(objetosDeTeste.size).toBe(0);
    vi.unstubAllEnvs();
  }, 30000);



  it('CSV real atravessa serviço frontend, BFF, autorização, auditoria e RLS', async () => {
    const request = await session('ADMINISTRADOR');
    const comando = { modo: 'LIVRE', csv: 'Descrição;Grupo;Venda;Controle\nProduto CSV BFF;Categoria CSV BFF;21,50;QUANTIDADE', mapa: { nome: 'Descrição', categoria: 'Grupo', precoVenda: 'Venda', controleEstoque: 'Controle' } };
    const previa = await importarCsv(empresaId, filialId, comando, false, request);
    expect(previa.estado).toBe('PREVIA');
    expect(previa.linhas[0].valores.precoVenda).toBe('21.50');
    const resultado = await importarCsv(empresaId, filialId, { ...comando, revisao: previa.revisao }, true, request);
    expect(resultado).toMatchObject({ estado: 'IMPORTADA', criados: 1, atualizados: 0 });
    expect((await importarCsv(empresaId, filialId, comando, false, request)).estado).toBe('JA_IMPORTADA');
    const exportacao = await request(`/api/empresa/empresas/${empresaId}/filiais/${filialId}/produtos/exportar`, { method: 'GET' });
    expect(exportacao.status).toBe(200);
    expect(exportacao.headers.get('content-type')).toContain('text/csv');
    const csv = await exportacao.text();
    expect(csv).toContain('Produto CSV BFF');
    const atualizar = { modo: 'DEFINIDO', csv: csv.replace('21.50', '22.00') };
    const previewUpdate = await importarCsv(empresaId, filialId, atualizar, false, request);
    expect(previewUpdate.estado).toBe('PREVIA');
    expect((await importarCsv(empresaId, filialId, { ...atualizar, revisao: previewUpdate.revisao }, true, request)).estado).toBe('IMPORTADA');
    const alheio = await request(`/api/empresa/empresas/${outraEmpresaId}/filiais/${outraFilialId}/produtos/importacao/previa`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(comando) });
    expect(alheio.status).toBe(403);
  });
  it('administrador cadastra/edita categoria e produto, troca filial sem novo login e exclui logicamente', async () => {
    const request = await session('ADMINISTRADOR');
    const categoria = await criarCategoria(
      empresaId,
      filialId,
      { nome: 'Acessórios BFF' },
      request,
    );
    await editarCategoria(
      empresaId,
      filialId,
      categoria.id,
      { nome: 'Acessórios editados BFF' },
      request,
    );
    expect(
      (
        await listarCategoriasPage(
          empresaId,
          filialId,
          { busca: 'editados BFF', pagina: 1, limite: 20 },
          undefined,
          request,
        )
      ).itens[0]?.nome,
    ).toBe('Acessórios editados BFF');
    const produto = await salvarProduto(
      empresaId,
      filialId,
      null,
      {
        nome: 'Capa BFF',
        categoriaId: categoria.id,
        precoVenda: '19.90',
        controleEstoque: 'QUANTIDADE',
      },
      request,
    );
    await salvarProduto(
      empresaId,
      filialId,
      produto.id,
      {
        nome: 'Capa editada BFF',
        categoriaId: categoria.id,
        precoVenda: '20.01',
        marca: null,
      },
      request,
    );
    expect(
      (
        await listarProdutos(
          empresaId,
          { ...query(filialId), busca: 'editada BFF' },
          undefined,
          request,
        )
      ).itens[0]?.precoVenda,
    ).toBe('20.01');
    expect(
      (
        await listarProdutos(
          empresaId,
          query(segundaFilialId),
          undefined,
          request,
        )
      ).total,
    ).toBe(0);
    await expect(
      registrarUnidade(
        empresaId,
        filialId,
        { produtoId: produto.id, imeis: [] },
        request,
      ),
    ).rejects.toMatchObject({ kind: 'conflict' });
    await excluirProduto(empresaId, filialId, produto.id, request);
    expect(
      (
        await listarProdutos(
          empresaId,
          { ...query(filialId), busca: 'Capa editada BFF' },
          undefined,
          request,
        )
      ).total,
    ).toBe(0);
  });
  it('operacional usa categoria existente, registra identidade/IMEI e recebe erros neutros de conflito e escopo', async () => {
    const admin = await session('ADMINISTRADOR');
    const request = await session('OPERACIONAL');
    const categoria = await criarCategoria(
      empresaId,
      filialId,
      { nome: 'Aparelhos BFF' },
      admin,
    );
    const produto = await salvarProduto(
      empresaId,
      filialId,
      null,
      {
        nome: 'Telefone BFF',
        categoriaId: categoria.id,
        precoVenda: '1234.56',
        controleEstoque: 'UNIDADES',
        marca: 'Teste',
        modelo: 'X',
        cor: 'Preto',
        armazenamento: '128 GB',
        condicao: 'SEMINOVO',
        bateria: '90%',
        garantia: '90 dias',
        codigoBarras: '000123',
      },
      request,
    );
    const unidade = await registrarUnidade(
      empresaId,
      filialId,
      { produtoId: produto.id, imeis: ['490154203237518'] },
      request,
    );
    expect(unidade).toMatchObject({
      conferida: false,
      classificacaoAtual: null,
      localAtualId: null,
    });
    expect(
      (
        await listarUnidades(
          empresaId,
          filialId,
          produto.id,
          1,
          undefined,
          request,
        )
      ).itens,
    ).toContainEqual(unidade);
    await expect(
      registrarUnidade(
        empresaId,
        filialId,
        { produtoId: produto.id, imeis: ['490154203237518'] },
        request,
      ),
    ).rejects.toEqual(new CatalogoRequestError('conflict'));
    await expect(
      excluirProduto(empresaId, filialId, produto.id, request),
    ).rejects.toEqual(new CatalogoRequestError('conflict'));
    await expect(
      criarCategoria(empresaId, filialId, { nome: 'Negada' }, request),
    ).rejects.toEqual(new CategoriaRequestError('forbidden'));
    await expect(
      listarProdutos(empresaId, query(segundaFilialId), undefined, request),
    ).rejects.toEqual(new CatalogoRequestError('forbidden'));
    await expect(
      listarProdutos(outraEmpresaId, query(outraFilialId), undefined, request),
    ).rejects.toEqual(new CatalogoRequestError('forbidden'));
    const superAdmin = await session('SUPER_ADMIN');
    await expect(
      listarProdutos(empresaId, query(filialId), undefined, superAdmin),
    ).rejects.toEqual(new CatalogoRequestError('forbidden'));
  });
  it('estoque #57: serviço frontend/BFF persiste movimentos, locais, filtros e repetição sem duplicação', async () => {
    const admin = await session('ADMINISTRADOR');
    const operacional = await session('OPERACIONAL');
    const categoria = await criarCategoria(
      empresaId,
      filialId,
      { nome: 'Estoque #57' },
      admin,
    );
    const produto = await salvarProduto(
      empresaId,
      filialId,
      null,
      {
        nome: 'Cabo estoque #57',
        categoriaId: categoria.id,
        precoVenda: '10.00',
        controleEstoque: 'QUANTIDADE',
      },
      admin,
    );
    // Fixture usa HTTP real e a sessão do administrador para cadastrar locais.
    async function criarLocal(codigo) {
      const result = await fetch(
        `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/locais`,
        {
          method: 'POST',
          headers: {
            Cookie: cookies.get('ADMINISTRADOR'),
            Origin: origin,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ codigo, descricao: codigo }),
        },
      );
      expect(result.status).toBe(201);
      return result.json();
    }
    const local = await criarLocal('PRATELEIRA57');
    const outro = await criarLocal('DEPOSITO57');
    const comando = {
      tipo: 'ENTRADA',
      produtoId: produto.id,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 3,
      localId: local.id,
      origem: 'Compra piloto',
      chaveIdempotencia: randomUUID(),
    };
    const registrar = (body, request = operacional) =>
      estoqueRequest(filialId, 'movimentos', {}, body, request);
    const primeiro = await registrar(comando);
    expect(primeiro).toMatchObject({
      repetido: false,
      saldo: { disponivel: 3 },
    });
    expect(await registrar(comando)).toMatchObject({
      repetido: true,
      movimento: { id: primeiro.movimento.id },
    });
    await registrar({
      ...comando,
      localId: outro.id,
      quantidade: 7,
      chaveIdempotencia: randomUUID(),
    });
    const saida = {
      tipo: 'SAIDA',
      produtoId: produto.id,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 4,
      localId: local.id,
      destino: 'Consumo',
      chaveIdempotencia: randomUUID(),
    };
    await expect(registrar(saida)).rejects.toThrow(/saldo no local de origem/);
    await registrar({
      ...saida,
      quantidade: 1,
      chaveIdempotencia: randomUUID(),
    });
    await registrar({
      tipo: 'AJUSTE',
      sentido: 'REDUCAO',
      produtoId: produto.id,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 1,
      localId: local.id,
      justificativa: 'Contagem piloto',
      chaveIdempotencia: randomUUID(),
    });
    expect(
      (
        await estoqueRequest(
          filialId,
          'saldos',
          { produtoId: produto.id },
          undefined,
          operacional,
        )
      ).itens[0].disponivel,
    ).toBe(8);
    expect(
      await estoqueRequest(
        filialId,
        'saldos',
        { produtoId: produto.id, localId: local.id },
        undefined,
        operacional,
      ),
    ).toMatchObject({
      total: 1,
      itens: [{ disponivel: 1, local: 'PRATELEIRA57', localId: local.id }],
    });
    expect(
      await estoqueRequest(
        filialId,
        'saldos',
        {
          produtoId: produto.id,
          localId: local.id,
          classificacao: 'PROPRIO_TERCEIRO',
        },
        undefined,
        operacional,
      ),
    ).toMatchObject({ total: 0 });
    const renomear = await fetch(
      `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/locais/${local.id}`,
      {
        method: 'PATCH',
        headers: {
          Cookie: cookies.get('ADMINISTRADOR'),
          Origin: origin,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ descricao: 'Prateleira atual #57' }),
      },
    );
    expect(renomear.status).toBe(200);
    const historico = await estoqueRequest(
      filialId,
      'movimentos',
      { produtoId: produto.id, localId: local.id },
      undefined,
      operacional,
    );
    expect(historico.total).toBe(3);
    expect(
      historico.itens.every((m) => m.local === 'Prateleira atual #57'),
    ).toBe(true);
    expect(JSON.stringify(historico)).not.toMatch(
      /chaveIdempotencia|hashConteudo/,
    );
    const segundaPagina = await estoqueRequest(
      filialId,
      'movimentos',
      { produtoId: produto.id, localId: local.id, pagina: '2', limite: '2' },
      undefined,
      operacional,
    );
    expect(segundaPagina).toMatchObject({ total: 3, pagina: 2 });
    expect(segundaPagina.itens).toHaveLength(1);
    // Local ausente, inativo e de outra filial não pode ser usado.
    const { localId: _local, ...semLocal } = comando;
    await expect(
      registrar({ ...semLocal, chaveIdempotencia: randomUUID() }),
    ).rejects.toThrow(/Confira os campos/);
    await expect(
      registrar({
        ...comando,
        localId: randomUUID(),
        chaveIdempotencia: randomUUID(),
      }),
    ).rejects.toThrow(/indisponível/);
    const inativo = await criarLocal('INATIVO57');
    const inativar = await fetch(
      `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/locais/${inativo.id}`,
      {
        method: 'PATCH',
        headers: {
          Cookie: cookies.get('ADMINISTRADOR'),
          Origin: origin,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ativo: false }),
      },
    );
    expect(inativar.status).toBe(200);
    await expect(
      registrar({
        ...comando,
        localId: inativo.id,
        chaveIdempotencia: randomUUID(),
      }),
    ).rejects.toThrow(/Operação recusada/);
    const terceiros = {
      ...semLocal,
      classificacao: 'PROPRIO_TERCEIRO',
      chaveIdempotencia: randomUUID(),
    };
    await registrar(terceiros);
    expect(
      (
        await estoqueRequest(
          filialId,
          'saldos',
          { produtoId: produto.id, classificacao: 'PROPRIO_TERCEIRO' },
          undefined,
          operacional,
        )
      ).itens[0].disponivel,
    ).toBe(3);
    await expect(
      estoqueRequest(segundaFilialId, 'saldos', {}, undefined, operacional),
    ).rejects.toThrow(/não autorizada/);
    await expect(
      estoqueRequest(outraFilialId, 'saldos', {}, undefined, admin),
    ).rejects.toThrow(/não autorizada/);
    const superAdmin = await session('SUPER_ADMIN');
    await expect(
      estoqueRequest(filialId, 'saldos', {}, undefined, superAdmin),
    ).rejects.toThrow(/não autorizada/);
    expect(
      (await estoqueRequest(segundaFilialId, 'saldos', {}, undefined, admin))
        .total,
    ).toBe(0);
    await expect(
      estoqueRequest(
        filialId,
        'saldos',
        { localId: 'invalido' },
        undefined,
        admin,
      ),
    ).rejects.toThrow(/Confira os campos/);
  });
  it('estoque #57: UNIDADES exige seleção, informa divergência e movimenta somente após RC-01 real', async () => {
    const admin = await session('ADMINISTRADOR');
    const operacional = await session('OPERACIONAL');
    const categoria = await criarCategoria(
      empresaId,
      filialId,
      { nome: 'Unidades estoque #57' },
      admin,
    );
    const produto = await salvarProduto(
      empresaId,
      filialId,
      null,
      {
        nome: 'Telefone estoque #57',
        categoriaId: categoria.id,
        precoVenda: '1000.00',
        controleEstoque: 'UNIDADES',
      },
      admin,
    );
    const unidade = await registrarUnidade(
      empresaId,
      filialId,
      { produtoId: produto.id, imeis: [] },
      operacional,
    );
    const diagnostico = await estoqueRequest(
      filialId,
      `reconciliacao/${produto.id}`,
      {},
      undefined,
      operacional,
    );
    expect(diagnostico.coerente).toBe(false);
    const localId = diagnostico.locais.find((l) => l.ativo).id;
    const comando = {
      tipo: 'ENTRADA',
      produtoId: produto.id,
      classificacao: 'PROPRIO_LOJA',
      localId,
      quantidade: 1,
      origem: 'Compra conferida',
      chaveIdempotencia: randomUUID(),
    };
    await expect(
      estoqueRequest(filialId, 'movimentos', {}, comando, operacional),
    ).rejects.toThrow(/Operação recusada/);
    // RC-01 é preparação explícita no backend existente, não parte do BFF #57.
    const baseAdmin = await estoqueRequest(
      filialId,
      `reconciliacao/${produto.id}`,
      {},
      undefined,
      admin,
    );
    const rc = await fetch(
      `${backendUrl}/empresas/${empresaId}/filiais/${filialId}/estoque/reconciliacao/${produto.id}`,
      {
        method: 'POST',
        headers: {
          Cookie: cookies.get('ADMINISTRADOR'),
          Origin: origin,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          base: baseAdmin.base,
          chaveIdempotencia: randomUUID(),
          justificativa: 'Contagem física zero',
          locais: diagnostico.locais
            .filter((l) => l.ativo)
            .map((l) => ({
              localId: l.id,
              contagem: 0,
              unidadesIds: [],
              novas: [],
            })),
          naoEncontradas: [unidade.id],
        }),
      },
    );
    expect(rc.status).toBe(201);
    expect(
      (
        await estoqueRequest(
          filialId,
          `reconciliacao/${produto.id}`,
          {},
          undefined,
          operacional,
        )
      ).coerente,
    ).toBe(true);
    const entrada = { ...comando, unidadesIds: [unidade.id] };
    const primeiro = await estoqueRequest(
      filialId,
      'movimentos',
      {},
      entrada,
      operacional,
    );
    expect(primeiro).toMatchObject({
      repetido: false,
      saldo: { disponivel: 1 },
      movimento: { unidadesIds: [unidade.id] },
    });
    expect(
      await estoqueRequest(filialId, 'movimentos', {}, entrada, operacional),
    ).toMatchObject({
      repetido: true,
      movimento: { id: primeiro.movimento.id },
    });
    expect(
      (
        await listarUnidades(
          empresaId,
          filialId,
          produto.id,
          1,
          undefined,
          operacional,
        )
      ).itens[0],
    ).toMatchObject({
      classificacaoAtual: 'PROPRIO_LOJA',
      localAtualId: localId,
    });
    await estoqueRequest(
      filialId,
      'movimentos',
      {},
      {
        ...entrada,
        tipo: 'SAIDA',
        origem: undefined,
        destino: 'Consumo conferido',
        chaveIdempotencia: randomUUID(),
      },
      operacional,
    );
    expect(
      (
        await estoqueRequest(
          filialId,
          'saldos',
          { produtoId: produto.id },
          undefined,
          operacional,
        )
      ).itens[0].disponivel,
    ).toBe(0);
  });
  it('operacionais atravessam frontend/BFF/API real com filtros, convite separado e transferência auditada', async () => {
    const admin = await session('ADMINISTRADOR');
    const input = { nome: 'Ana Usuários BFF', email: `ana-usuarios-${suffix}@example.test` };
    const usuario = await salvarOperacional(empresaId, filialId, null, input, admin);
    expect(usuario).toMatchObject({ ...input, filialId, estado: 'PENDENTE_ATIVACAO', habilitada: false });
    expect(await database.conviteAdministrador.count({ where: { usuarioId: usuario.id } })).toBe(0);
    const filtro = { busca: input.email.toUpperCase(), estado: 'PENDENTE_ATIVACAO', pagina: 1, limite: 20 };
    expect((await listarOperacionais(empresaId, filialId, filtro, undefined, admin)).itens.map((u) => u.id)).toEqual([usuario.id]);
    expect((await listarOperacionais(empresaId, null, filtro, undefined, admin)).total).toBe(1);
    await salvarOperacional(empresaId, filialId, usuario.id, { ...input, nome: 'Ana Editada BFF' }, admin);
    expect((await consultarOperacional(empresaId, filialId, usuario.id, undefined, admin)).nome).toBe('Ana Editada BFF');
    await expect(salvarOperacional(empresaId, filialId, null, { ...input, email: emails.ADMINISTRADOR }, admin)).rejects.toMatchObject({ kind: 'conflict' });
    const operacional = await session('OPERACIONAL');
    await expect(listarOperacionais(empresaId, filialId, filtro, undefined, operacional)).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(listarOperacionais(outraEmpresaId, outraFilialId, filtro, undefined, admin)).rejects.toMatchObject({ kind: 'forbidden' });
    await solicitarConviteOperacional(empresaId, filialId, usuario.id, admin);
    expect(await database.conviteAdministrador.count({ where: { usuarioId: usuario.id } })).toBe(1);
    const movido = await transferirOperacional(empresaId, filialId, usuario, segundaFilialId, admin);
    expect(movido.filialId).toBe(segundaFilialId);
    await expect(consultarOperacional(empresaId, filialId, usuario.id, undefined, admin)).rejects.toMatchObject({ kind: 'not-found' });
    expect((await consultarOperacional(empresaId, segundaFilialId, usuario.id, undefined, admin)).id).toBe(usuario.id);
    expect((await listarOperacionais(empresaId, filialId, filtro, undefined, admin)).total).toBe(0);
    expect(await database.usuarioFilialHistorico.count({ where: { usuarioId: usuario.id } })).toBe(2);
    expect(await database.eventoAuditoria.findFirst({ where: { entidadeId: usuario.id, acao: 'TRANSFERIR_OPERACIONAL' } })).toMatchObject({ empresaId });
  });
  it.each(['QUANTIDADE', 'UNIDADES'])('OS #94: estorno e conferência de %s atravessam serviço frontend, BFF, HTTP real e estoque', async (controleEstoque) => {
    const admin = await session('ADMINISTRADOR');
    const operacional = await session('OPERACIONAL');
    const categoria = await criarCategoria(empresaId, filialId, { nome: `Peças para OS #94 ${controleEstoque}` }, admin);
    const produto = await salvarProduto(empresaId, filialId, null, {
      nome: `Tela para OS #94 ${controleEstoque}`, categoriaId: categoria.id, precoVenda: '25.00', controleEstoque,
    }, admin);
    const local = await database.localEstoque.findFirstOrThrow({ where: { empresaId, filialId, protegido: true } });
    const unidades = [];
    if (controleEstoque === 'UNIDADES') {
      const reconciliacao = `reconciliacao/${produto.id}`;
      const diagnostico = await estoqueRequest(filialId, reconciliacao, {}, undefined, admin);
      const resultado = await fetch(`${backendUrl}/empresas/${empresaId}/filiais/${filialId}/estoque/${reconciliacao}`, {
        method: 'POST', headers: { cookie: cookies.get('ADMINISTRADOR'), origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base: diagnostico.base, chaveIdempotencia: randomUUID(), justificativa: 'Conferência inicial sem estoque',
          locais: diagnostico.locais.filter(item => item.ativo).map(item => ({ localId: item.id, contagem: 0, unidadesIds: [], novas: [] })),
          naoEncontradas: [],
        }),
      });
      expect(resultado.status).toBe(201);
      for (let indice = 0; indice < 3; indice += 1) {
        const unidade = await registrarUnidade(empresaId, filialId, { produtoId: produto.id, imeis: [] }, admin);
        unidades.push(unidade.id);
      }
    }
    const selecionar = (...indices) => unidades.length ? { unidadesIds: indices.map(indice => unidades[indice]) } : {};
    await estoqueRequest(filialId, 'movimentos', {}, {
      tipo: 'ENTRADA', produtoId: produto.id, localId: local.id, classificacao: 'PROPRIO_LOJA',
      quantidade: 3, origem: 'Recebimento para teste da OS', custoUnitario: '10.00', chaveIdempotencia: randomUUID(),
      ...selecionar(0, 1, 2),
    }, admin);
    const consultarSaldo = async () => (await estoqueRequest(filialId, 'saldos', { produtoId: produto.id }, undefined, admin)).itens[0].disponivel;

    const { ordemServico } = await abrirOs(filialId, {
      chaveIdempotencia: randomUUID(), cliente: { cpf: '52998224725', nome: 'Cliente OS 94', telefone: '11988887777' },
      aparelho: { marca: 'Marca', modelo: null, cor: null, identificadores: [] },
      defeitoRelatado: 'Tela danificada', checklist: [{ item: 'Tela', condicao: 'Trincada', observacao: null }],
    }, admin);
    const osId = ordemServico.id;
    await publicarProposta(filialId, osId, {
      chaveIdempotencia: randomUUID(), tipo: 'PRECO_ACORDADO', diagnostico: 'Substituir tela', valorTotal: '25.00',
    }, admin);
    const executar = (tipo, input) => executarComando(filialId, osId, { tipo, input }, admin);
    await executar('decisoes/presencial', {
      chaveIdempotencia: randomUUID(), numeroVersao: 1, tipo: 'AUTORIZADA',
      clienteIdentificacao: 'Cliente presente', referenciaManifestacao: 'Autorização presencial',
    });
    await executar('execucao/iniciar', {});
    await executar('pecas', { chaveIdempotencia: randomUUID(), numeroVersao: 1, produtoId: produto.id, localId: local.id, quantidade: 3, ...selecionar(0, 1, 2) });
    const consultarPeca = async (request = admin) => (await listarPecas(filialId, osId, new URLSearchParams(), request)).itens[0];
    const { usoId } = await consultarPeca();
    const estornar = { tipo: 'estorno-peca', referenciaId: usoId, input: { chaveIdempotencia: randomUUID(), quantidade: 2, motivo: 'Peças recuperadas', ...selecionar(0, 1) } };
    await expect(executarComando(filialId, osId, estornar, operacional)).rejects.toMatchObject({ kind: 'forbidden' });
    await executarComando(filialId, osId, estornar, admin);
    expect(await consultarSaldo()).toBe(0);
    const pecaEstornada = await consultarPeca();
    expect(pecaEstornada).toMatchObject({ quantidadePendente: 2, quantidadeAplicada: 1 });
    const [{ id: referenciaId }] = pecaEstornada.historico.estornos;
    const apta = { tipo: 'conferencia-peca', referenciaId, input: { chaveIdempotencia: randomUUID(), quantidade: 1, condicao: 'APTA', localId: local.id, ...selecionar(0) } };
    await executarComando(filialId, osId, apta, admin);
    await executarComando(filialId, osId, apta, admin);
    await expect(executarComando(filialId, osId, { ...apta, input: { ...apta.input, observacao: 'Conteúdo alterado' } }, admin)).rejects.toMatchObject({ kind: 'conflict' });
    await executarComando(filialId, osId, { tipo: 'conferencia-peca', referenciaId, input: {
      chaveIdempotencia: randomUUID(), quantidade: 1, condicao: 'INAPTA', observacao: 'Separada para descarte', ...selecionar(1),
    } }, admin);
    expect(await consultarSaldo()).toBe(1);
    expect(await consultarPeca(operacional)).toMatchObject({
      quantidadeEstornada: 2, quantidadeDevolvida: 1, quantidadeInapta: 1, quantidadePendente: 0,
      historico: { estornos: [{ motivo: 'Peças recuperadas', totalConferencias: 2, conferencias: [
        { condicao: 'APTA', localId: local.id, ...selecionar(0) }, { condicao: 'INAPTA', observacao: 'Separada para descarte', ...selecionar(1) },
      ] }] },
    });
    if (unidades.length) {
      expect(await consultarUnidade(empresaId, filialId, unidades[0], undefined, admin)).toMatchObject({ localAtualId: local.id, conferida: true });
      expect(await consultarUnidade(empresaId, filialId, unidades[1], undefined, admin)).toMatchObject({ localAtualId: null });
    }
  });
  it.skipIf(process.env.KORUS_BROWSER_ORCAMENTOS !== '1')(
    'reabre orçamento com outro vendedor em desktop e mobile',
    async () => {
      const { smokeOrcamentos } = await import('./orcamentos-browser-smoke.mjs');
      await session('SUPER_ADMIN');
      const configurar = async (versaoEsperada, alteracoes) => {
        const resposta = await fetch(backendUrl + `/super-admin/empresas/${empresaId}/modulos`, {
          method: 'PATCH',
          headers: { cookie: cookies.get('SUPER_ADMIN'), origin, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            versaoEsperada, justificativa: 'Validação de Orçamentos', alteracoes,
          }),
        });
        expect(resposta.status, await resposta.text()).toBe(200);
      };
      await configurar('1', [
        { codigo: 'ORCAMENTOS', habilitado: true },
        { codigo: 'WHITE_LABEL', habilitado: true },
        { codigo: 'ORDENS_SERVICO', habilitado: false },
        { codigo: 'VENDAS_CAIXA', habilitado: false },
      ]);
      const email = `colega-${suffix}@example.test`;
      await database.usuario.create({ data: {
        nome: 'Colega da filial', email, empresaId, filialId, perfil: 'OPERACIONAL',
        estado: 'ATIVA', habilitada: true,
        credencial: { create: { senhaHash: await criarHashDeSenha('senha-de-teste') } },
      } });
      const categoria = await database.categoria.create({ data: { nome: 'Demonstração', empresaId } });
      const [cadeira, notebook] = await Promise.all([
        database.produto.create({ data: { empresaId, filialId, categoriaId: categoria.id, controleEstoque: 'QUANTIDADE', nome: 'Cadeira', precoVenda: '649.95' } }),
        database.produto.create({ data: { empresaId, filialId, categoriaId: categoria.id, controleEstoque: 'UNIDADES', nome: 'Notebook', precoVenda: '2499.90' } }),
      ]);
      const local = await database.localEstoque.findFirstOrThrow({ where: { empresaId, filialId, protegido: true } });
      const gestor = await session('ADMINISTRADOR');
      await estoqueRequest(filialId, 'movimentos', {}, {
        tipo: 'ENTRADA', produtoId: cadeira.id, localId: local.id, classificacao: 'PROPRIO_LOJA',
        quantidade: 4, origem: 'Demonstração de Orçamentos', custoUnitario: '10.00', chaveIdempotencia: randomUUID(),
      }, gestor);
      await smokeOrcamentos({
        publicarMarca: async () => {
          const base = backendUrl + '/super-admin/empresas/' + empresaId + '/white-label';
          const headers = { cookie: cookies.get('SUPER_ADMIN'), origin, 'Content-Type': 'application/json' };
          const editar = await fetch(base + '/rascunho', {
            method: 'PATCH', headers,
            body: JSON.stringify({ revisao: 0, nome: 'Casa da Serra', cabecalho: 'SECUNDARIA', primaria: '#22C55E' }),
          });
          expect(editar.status, await editar.text()).toBe(200);
          const publicar = await fetch(base + '/publicar', {
            method: 'POST', headers, body: JSON.stringify({ revisao: 1 }),
          });
          expect(publicar.status, await publicar.text()).toBe(200);
        },
        origem: origin, backendUrl, filialId, vendedor: emails.OPERACIONAL, colega: email, administrador: emails.ADMINISTRADOR,
        alterarPrecos: () => database.$transaction([
          database.produto.update({ where: { id: notebook.id }, data: { precoVenda: '2600.00' } }),
          database.produto.update({ where: { id: cadeira.id }, data: { precoVenda: '600.00' } }),
        ]),
        vencerCaptura: async () => {
          const orcamento = await database.orcamento.findUniqueOrThrow({ where: { empresaId_numero: { empresaId, numero: 2n } } });
          await database.itemOrcamento.updateMany({
            where: { orcamentoId: orcamento.id, versao: 2, produtoId: notebook.id },
            data: { capturadoEm: new Date(Date.now() - 8 * 86_400_000) },
          });
        },
        prepararPdv: async () => {
          expect(await database.reservaVenda.count({ where: { produtoId: cadeira.id } })).toBe(0);
          await configurar('3', [
            { codigo: 'ESTOQUE', habilitado: true },
            { codigo: 'VENDAS_CAIXA', habilitado: true },
          ]);
          await session('ADMINISTRADOR');
          const abertura = await fetch(backendUrl + '/empresas/' + empresaId + '/filiais/' + filialId + '/caixas', {
            method: 'POST', headers: { cookie: cookies.get('ADMINISTRADOR'), origin, 'Content-Type': 'application/json' },
            body: JSON.stringify({ chaveIdempotencia: randomUUID(), fundoInicial: '0.00' }),
          });
          expect(abertura.status).toBe(201);
        },
        desativarEstoque: () => configurar('2', [{ codigo: 'ESTOQUE', habilitado: false }]),
      });
      const orcamento = await database.orcamento.findUniqueOrThrow({ where: { empresaId_numero: { empresaId, numero: 2n } } });
      const eventos = await database.eventoAuditoria.findMany({
        where: { entidadeId: orcamento.id, acao: 'EDITAR_ORCAMENTO' }, orderBy: { ocorridoEm: 'asc' },
      });
      expect(eventos).toHaveLength(2);
      expect(eventos.at(-1).depois).toMatchObject({ excecoesPreco: [{ precoUnitario: '2499.90', justificativa: 'Manter condição negociada' }] });
      const saldo = await database.saldoLocal.findFirstOrThrow({ where: { produtoId: cadeira.id, localId: local.id } });
      expect(saldo.quantidade).toBe(3);
      expect(await database.reservaVenda.count({ where: { produtoId: cadeira.id, estado: 'CONSUMIDA' } })).toBe(1);
      expect(await database.pagamentoVenda.count({ where: { empresaId, filialId } })).toBe(2);
      expect(await database.caixaMovimento.count({ where: { empresaId, filialId, tipo: 'ESTORNO_VENDA' } })).toBe(2);
    },
    360_000,
  );
  it.skipIf(process.env.KORUS_BROWSER_CLIENTES !== '1')(
    'captura a listagem de Clientes em desktop e mobile',
    async () => {
      const { smokeClientes } = await import('./clientes-browser-smoke.mjs');
      await smokeClientes({ origem: origin, backendUrl, empresaId, filialId, email: emails.OPERACIONAL });
    },
    180_000,
  );
  it.skipIf(process.env.KORUS_BROWSER_SMOKE !== '1')(
    'mantém somente o ambiente descartável disponível para smoke no navegador',
    async () => {
      rmSync(browserDone, { force: true });
      writeFileSync(
        browserFile,
        JSON.stringify({
          backendUrl,
          empresaId,
          filialId,
          segundaFilialId,
          emails,
        }),
      );
      console.log(
        'Smoke disponível; finalize criando .catalogo-browser.done.log na raiz.',
      );
      await new Promise((resolve, reject) => {
        const started = Date.now();
        const timer = setInterval(() => {
          if (existsSync(browserDone)) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() - started > 15 * 60_000) {
            clearInterval(timer);
            reject(new Error('Smoke não finalizado em 15 minutos.'));
          }
        }, 500);
      });
    },
    16 * 60_000,
  );
  it('BFF preserva o envelope real de módulo desabilitado em leituras e comandos', async () => {
    await session('SUPER_ADMIN');
    const anterior = await session('OPERACIONAL');
    const baseCatalogo = `/api/empresa/empresas/${empresaId}/filiais/${filialId}`;
    const desabilitada = await fetch(backendUrl + `/super-admin/empresas/${empresaId}/modulos`, {
      method: 'PATCH',
      headers: { cookie: cookies.get('SUPER_ADMIN'), origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        versaoEsperada: '1',
        justificativa: 'Validação dos relays operacionais',
        alteracoes: ['ORDENS_SERVICO', 'VENDAS_CAIXA', 'ESTOQUE', 'CATALOGO']
          .map((codigo) => ({ codigo, habilitado: false })),
      }),
    });
    expect(desabilitada.status).toBe(200);
    expect((await anterior(baseCatalogo + '/produtos')).status).toBe(200);
    const atual = await session('OPERACIONAL');
    const respostas = [
      await atual(baseCatalogo + '/produtos'),
      await atual(baseCatalogo + '/produtos/exportar'),
      await atual(baseCatalogo + '/produtos/importacao/previa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modo: 'LIVRE', csv: 'Produto\nCapa' }),
      }),
      await atual(`/api/empresa/estoque/movimentos?filialId=${filialId}`),
      await atual(`/api/empresa/ordens-servico?filialId=${filialId}`),
    ];
    for (const resposta of respostas) {
      expect(resposta.status).toBe(403);
      expect(resposta.headers.get('cache-control')).toBe('no-store');
      expect(await resposta.json()).toEqual({
        statusCode: 403,
        code: 'MODULE_DISABLED',
        message: 'Este módulo não está habilitado para a empresa.',
        requestId: expect.any(String),
      });
    }
  });
});
