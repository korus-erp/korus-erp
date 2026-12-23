import { hashToken } from '../src/auth/auth.service.js';
import { sessaoInterna } from '../src/database/transaction-executors.js';
import { ExpirarVendasService } from '../src/vendas/expirar-vendas.service.js';
import { VendasRepository } from '../src/vendas/vendas.repository.js';
import type { FilialAuthorizationContext } from '../src/authorization/authorization-context.js';
import { prepararSemEntregaConcorrente, rastrearOperacoesDeTeste } from './persistence-lifecycle.js';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import type { InjectOptions } from 'fastify';
import { it as casoVitest, type TestContext } from 'vitest';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';

const origin = 'http://localhost:3000';

describe('vendas HTTP/PostgreSQL', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtime: Pool;
  let senhaHash: string;
  let sinalCaso: AbortSignal;
  const operacoes = rastrearOperacoesDeTeste();

  function executarCaso({ signal }: TestContext, executar: () => Promise<void>) {
    sinalCaso = signal;
    // O prazo do Vitest encerra a espera do runner, mas a função pode continuar.
    return operacoes.acompanhar(Promise.resolve().then(executar));
  }

  const it = Object.assign(
    (nome: string, executar: () => Promise<void>, timeout?: number) =>
      casoVitest(nome, (contexto) => executarCaso(contexto, executar), timeout),
    {
      each: <T>(casos: readonly T[]) =>
        (nome: string, executar: (caso: T) => Promise<void>, timeout?: number) =>
          casoVitest.for(casos)(nome, { timeout }, (caso, contexto) =>
            executarCaso(contexto, () => executar(caso))),
    },
  );

  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('Banco descartável obrigatório.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    runtime = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha('senha-de-teste');
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureAuthHttp(app, config);
    await app.init();
  });

  beforeEach(({ signal }) =>
    operacoes.prepararProximoCaso(signal, () =>
      prepararSemEntregaConcorrente(app, () => {
        signal.throwIfAborted();
        return limparBancoDePersistencia(database, 'vendas');
      }),
    ),
  );

  afterEach(() => operacoes.aguardar());

  afterAll(async () => {
    await operacoes.aguardar();
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  function requisitar(opcoes: InjectOptions) {
    sinalCaso.throwIfAborted();
    return operacoes.acompanhar(app.inject(opcoes));
  }

  async function tenant() {
    return database.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: cadastroPersistidoParaTeste(),
      });
      await tx.empresaModulo.update({
        where: { empresaId_codigo: { empresaId: empresa.id, codigo: 'ORDENS_SERVICO' } },
        data: { habilitado: true },
      });
      const filiais = await Promise.all(
        ['Centro', 'Norte', 'Inativa'].map((nome, i) =>
          tx.filial.create({
            data: {
              empresaId: empresa.id,
              nome,
              cnpj:
                i === 0
                  ? empresa.cnpj
                  : `${empresa.cnpj.slice(0, 8)}${String(i).padStart(6, '0')}`,
              endereco: 'Rua teste',
              contato: 'Teste',
              ativa: i !== 2,
            },
          }),
        ),
      );
      const categoria = await tx.categoria.create({
        data: { empresaId: empresa.id, nome: 'Catálogo' },
      });
      return { empresa, filiais, categoria };
    });
  }
  async function session(
    perfil: UsuarioPerfil,
    empresaId: string | null,
    filialId: string | null = null,
  ) {
    const user = await database.usuario.create({
      data: {
        nome: 'Teste',
        email: `${randomUUID()}@test`,
        perfil,
        empresaId,
        filialId,
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash } },
      },
    });
    return autenticar(user);
  }
  async function autenticar(
    user: Awaited<ReturnType<typeof database.usuario.create>>,
  ) {
    const response = await requisitar({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha: 'senha-de-teste' },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find(
      (item) => item.name === 'korus_session',
    );
    if (!cookie) throw new Error('Cookie obrigatório.');
    const { id: sessaoId } = await database.sessao.findUniqueOrThrow({
      where: { tokenHash: hashToken(cookie.value) },
      select: { id: true },
    });
    return {
      user,
      sessaoId,
      headers: { origin, cookie: `korus_session=${cookie.value}` },
    };
  }

  function contagens(dinheiro: string) {
    return {
      DINHEIRO: dinheiro,
      PIX: '0.00',
      CARTAO_DEBITO: '0.00',
      CARTAO_CREDITO: '0.00',
    };
  }

  async function post(
    headers: Record<string, string>,
    target: string,
    payload: Record<string, unknown>,
  ) {
    return requisitar({ method: 'POST', url: target, headers, payload });
  }

  function withRuntimeContext<T>(
    empresaId: string,
    filialId: string,
    usuarioId: string,
    operation: (client: PoolClient) => Promise<T>,
    perfil: 'ADMINISTRADOR' | 'OPERACIONAL' = 'ADMINISTRADOR',
  ): Promise<T> {
    sinalCaso.throwIfAborted();
    return operacoes.acompanhar((async () => {
      const client = await runtime.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `SELECT set_config('app.current_usuario_id', $1, true),
                set_config('app.current_perfil', $4, true),
                set_config('app.current_empresa_id', $2, true),
                set_config('app.current_filial_id', $3, true),
                set_config('app.current_access', 'READ_WRITE', true)`,
          [usuarioId, empresaId, filialId, perfil],
        );
        const result = await operation(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    })());
  }

  function entrada(produtoId: string, extra: Record<string, unknown> = {}) {
    return {
      tipo: 'ENTRADA',
      produtoId,
      classificacao: 'PROPRIO_LOJA',
      quantidade: 1,
      custoUnitario: '10.00',
      origem: 'Compra',
      chaveIdempotencia: randomUUID(),
      ...extra,
    };
  }
  async function loja(fundoInicial = '0.00') {
    const { empresa, filiais, categoria } = await tenant();
    const empresaId = empresa.id,
      filialId = filiais[0].id;
    const admin = await session('ADMINISTRADOR', empresaId);
    const op = await session('OPERACIONAL', empresaId, filialId);
    const base = `/empresas/${empresaId}/filiais/${filialId}`;
    const vendas = base + '/vendas';
    const caixa = await post(admin.headers, base + '/caixas', {
      chaveIdempotencia: randomUUID(),
      fundoInicial,
      ...(fundoInicial !== '0.00' && { motivoFundoInicial: 'Troco inicial' }),
    });
    expect(caixa.statusCode, caixa.body).toBe(201);
    const caixaId: string = caixa.json().caixa.id;
    const iniciar = () => ({ chaveIdempotencia: randomUUID(), caixaId });
    const get = (url: string, headers = op.headers) =>
      requisitar({ method: 'GET', url, headers });
    const vincular = (
      id: string,
      payload: Record<string, unknown>,
      headers = op.headers,
    ) =>
      requisitar({
        method: 'PUT',
        url: vendas + '/' + id + '/cliente',
        payload,
        headers,
      });
    return {
      empresaId,
      filialId,
      filiais,
      categoria,
      op,
      admin,
      base,
      vendas,
      iniciar,
      caixaId,
      get,
      vincular,
    };
  }

  const cliente = () => ({
    cpf: '529.982.247-25',
    nome: 'Ana',
    telefone: '(11) 98765-4321',
    versaoEsperada: 1,
    chaveIdempotencia: randomUUID(),
  });

  it('deriva vendedor, rejeita autoridade externa e preserva resultado e histórico sob concorrência', async () => {
    const f = await loja();
    const outro = await session('OPERACIONAL', f.empresaId, f.filialId);
    const superAdmin = await session('SUPER_ADMIN', null);
    const inicio = f.iniciar();
    expect((await post(superAdmin.headers, f.vendas, inicio)).statusCode).toBe(
      403,
    );
    expect((await f.get(f.vendas, superAdmin.headers)).statusCode).toBe(403);
    expect(
      (
        await post(f.op.headers, f.vendas, {
          ...inicio,
          vendedorId: outro.user.id,
        })
      ).statusCode,
    ).toBe(400);
    const [a, b] = await Promise.all([
      post(f.op.headers, f.vendas, inicio),
      post(f.op.headers, f.vendas, inicio),
    ]);
    expect([a.statusCode, b.statusCode], a.body).toEqual([201, 201]);
    expect(
      [a.json().repetida, b.json().repetida].sort(
        (x, y) => Number(x) - Number(y),
      ),
    ).toEqual([false, true]);
    const venda = a.json().venda;
    expect(venda).toEqual(b.json().venda);
    expect(venda).toMatchObject({
      vendedorId: f.op.user.id,
      clienteId: null,
      versao: 1,
      estado: 'EM_ANDAMENTO',
      expiraEm: null,
    });
    expect((await post(outro.headers, f.vendas, inicio)).statusCode).toBe(409);
    const id: string = venda.id;
    const body = cliente();
    expect((await f.vincular(id, body, outro.headers)).statusCode).toBe(403);
    expect(
      (await f.vincular(id, { ...body, cpf: '11111111111' })).statusCode,
    ).toBe(400);
    const repeticoes = await Promise.all([
      f.vincular(id, body),
      f.vincular(id, { ...body, cpf: '52998224725', telefone: '11987654321' }),
    ]);
    expect(
      repeticoes.map((r) => r.statusCode),
      repeticoes[0].body,
    ).toEqual([200, 200]);
    expect(repeticoes[0].json().venda).toEqual(repeticoes[1].json().venda);
    expect(
      (await f.vincular(id, { ...body, cpf: '12345678909' })).statusCode,
    ).toBe(409);
    const corrida = await Promise.all(
      ['12345678909', '11144477735'].map((cpf) =>
        f.vincular(
          id,
          { ...cliente(), cpf, versaoEsperada: 2 },
          f.admin.headers,
        ),
      ),
    );
    expect(corrida.map((r) => r.statusCode).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    expect((await f.vincular(id, body)).json().venda).toEqual(
      repeticoes[0].json().venda,
    );
    expect((await post(f.op.headers, f.vendas, inicio)).json().venda).toEqual(
      venda,
    );
    const detalhe = await f.get(f.vendas + '/' + id, outro.headers);
    expect(detalhe.json()).toMatchObject({
      vendedorId: f.op.user.id,
      versao: 3,
      itens: [],
    });
    expect(detalhe.body).not.toContain('11987654321');
    const historico = await f.get(
      f.vendas + '/' + id + '/historico?limite=1&pagina=3',
    );
    expect(historico.json()).toMatchObject({
      total: 3,
      itens: [
        { acao: 'VINCULAR_CLIENTE', atorUsuarioId: f.admin.user.id, versao: 3 },
      ],
    });
    expect(historico.body).not.toMatch(/cpf|telefone|hash|chave/i);
    const eventos = await database.eventoAuditoria.findMany({
      where: { entidadeId: id },
    });
    expect(eventos).toHaveLength(3);
    expect(JSON.stringify(eventos)).not.toMatch(
      /52998224725|11987654321|Ana|hashConteudo/,
    );
    expect(
      (await f.get(f.vendas + '?estado=EM_ANDAMENTO&limite=1')).json(),
    ).toMatchObject({ total: 1, itens: [{ id }] });
    expect((await f.get(f.vendas + '?cpf=52998224725')).statusCode).toBe(400);
    expect(
      (await f.get(f.vendas + '?inicio=2000-01-01&fim=2000-01-01')).json()
        .total,
    ).toBe(0);
    expect(
      (await f.get(f.vendas + '?clienteId=' + detalhe.json().cliente.id)).json()
        .total,
    ).toBe(1);
    expect(
      (
        await requisitar({
          method: 'POST',
          url: f.vendas,
          headers: { cookie: f.op.headers.cookie },
          payload: inicio,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await requisitar({ method: 'GET', url: f.vendas })).statusCode,
    ).toBe(401);
    expect(
      (await post(f.op.headers, f.vendas + '/' + id + '/itens', {})).statusCode,
    ).toBe(400);
  });

  async function carrinho(quantidade = 3, fundoInicial = '0.00') {
    const f = await loja(fundoInicial);
    const produto = await post(f.admin.headers, f.base + '/produtos', {
      nome: 'Capa',
      precoVenda: '12.35',
      categoriaId: f.categoria.id,
      controleEstoque: 'QUANTIDADE',
    });
    expect(produto.statusCode, produto.body).toBe(201);
    const produtoId = produto.json().id as string;
    const local = await database.localEstoque.findFirstOrThrow({
      where: { filialId: f.filialId, protegido: true },
    });
    const localId = local.id;
    const receber = await post(
      f.admin.headers,
      f.base + '/estoque/movimentos',
      entrada(produtoId, { localId, quantidade }),
    );
    expect(receber.statusCode, receber.body).toBe(201);
    const abrir = async () =>
      (await post(f.op.headers, f.vendas, f.iniciar())).json().venda
        .id as string;
    const id = await abrir();
    const url = f.vendas + '/' + id;
    const item = {
      versaoEsperada: 1,
      chaveIdempotencia: randomUUID(),
      produtoId,
      localId,
      quantidade: 1,
    };
    const adicionar = (venda = id, body: Record<string, unknown> = item) =>
      post(f.op.headers, f.vendas + '/' + venda + '/itens', body);
    const cancelar = (headers = f.op.headers) =>
      post(headers, url + '/cancelamento', {
        chaveIdempotencia: randomUUID(),
        versaoEsperada: 2,
      });
    const saldo = async (livre: number, reservado: number) => {
      expect(
        await database.saldoEstoque.findFirstOrThrow({ where: { produtoId } }),
      ).toMatchObject({
        quantidadeDisponivel: livre,
        quantidadeReservada: reservado,
      });
      expect(
        (
          await database.saldoLocal.aggregate({
            where: { produtoId },
            _sum: { quantidade: true },
          })
        )._sum.quantidade,
      ).toBe(livre + reservado);
    };
    const vencer = async () => {
      await pool.query(
        "UPDATE vendas SET expira_em=clock_timestamp()-interval '1 second' WHERE id=$1",
        [id],
      );
      await pool.query(
        'UPDATE reservas_venda SET expira_em=v.expira_em FROM vendas v WHERE v.id=venda_id AND v.id=$1',
        [id],
      );
    };
    return {
      ...f,
      id,
      url,
      abrir,
      produtoId,
      localId,
      item,
      adicionar,
      cancelar,
      saldo,
      vencer,
    };
  }

  function processador() {
    const job = new ExpirarVendasService();
    job.conectar(process.env.TEST_VENDAS_EXPIRACAO_URL!);
    return {
      executar: () => {
        sinalCaso.throwIfAborted();
        return operacoes.acompanhar(job.executar());
      },
      onModuleDestroy: () => job.onModuleDestroy(),
    };
  }

  function controle(versaoEsperada: number) {
    return { versaoEsperada, chaveIdempotencia: randomUUID() };
  }

  async function comercial(fundoInicial = '0.00') {
    const f = await carrinho(8, fundoInicial);
    const inicial = await f.adicionar(f.id, { ...f.item, quantidade: 2 });
    expect(inicial.statusCode, inicial.body).toBe(201);
    const itemId = inicial.json().carrinho.itemId as string;
    const put = (
      url: string,
      payload: Record<string, unknown>,
      headers = f.op.headers,
    ) => requisitar({ method: 'PUT', url, payload, headers });
    const politica = (
      payload: Record<string, unknown>,
      headers = f.admin.headers,
    ) => put(f.vendas + '/politica', payload, headers);
    const limites = (escopo = 'EMPRESA', versao = 0, valor = '5.00') => ({
      ...controle(versao),
      escopo,
      limiteDescontoPercentual: valor,
      limiteAcrescimoPercentual: valor,
    });
    const ajuste = (versao = 2) => ({
      ...controle(versao),
      tipo: 'DESCONTO',
      modalidade: 'PERCENTUAL',
      valor: '10.00',
    });
    const ajustar = (
      payload: Record<string, unknown> = ajuste(),
      headers = f.op.headers,
    ) => put(f.url + '/ajuste-comercial', payload, headers);
    const solicitar = (versao = 3, headers = f.op.headers) =>
      post(headers, f.url + '/aprovacoes', {
        ...controle(versao),
        justificativa: 'Cotação exclusiva',
      });
    const pendente = async () => {
      const a = await ajustar();
      expect(a.statusCode, a.body).toBe(200);
      const s = await solicitar();
      expect(s.statusCode, s.body).toBe(201);
      return s.json().carrinho.aprovacaoId as string;
    };
    const decidir = (
      id: string,
      decisao = 'APROVAR',
      versao = 4,
      headers = f.admin.headers,
      cmd = controle(versao),
    ) =>
      post(headers, f.url + '/aprovacoes/' + id + '/decisao', {
        ...cmd,
        decisao,
        justificativa: 'Análise interna',
      });
    const editar = (versao: number, quantidade: number) =>
      requisitar({
        method: 'PATCH',
        url: f.url + '/itens/' + itemId,
        headers: f.op.headers,
        payload: { ...controle(versao), quantidade },
      });
    const cancelarVenda = (versao: number) =>
      post(f.op.headers, f.url + '/cancelamento', controle(versao));
    const fila = (query = '', headers = f.admin.headers) =>
      f.get(f.vendas + '/aprovacoes' + query, headers);
    const detalhe = async () => (await f.get(f.url)).json();
    const validar = () =>
      app.get(VendasRepository).transaction(
        {
          scope: 'FILIAL',
          access: 'READ_WRITE',
          perfil: 'OPERACIONAL',
          usuarioId: f.op.user.id,
          [sessaoInterna]: f.op.sessaoId,
          empresaId: f.empresaId,
          filialId: f.filialId,
          state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
        } as FilialAuthorizationContext,
        'escrita',
        (tx) => tx.validarElegibilidadeComercial(f.id),
      );
    return {
      ...f,
      itemId,
      politica,
      limites,
      ajuste,
      ajustar,
      solicitar,
      pendente,
      decidir,
      editar,
      cancelarVenda,
      fila,
      detalhe,
      validar,
    };
  }

  async function pronta(fundoInicial = '0.00') {
    const f = await comercial(fundoInicial);
    const vinculo = await f.vincular(f.id, { ...cliente(), ...controle(2) });
    expect(vinculo.statusCode, vinculo.body).toBe(200);
    const cmd = {
      ...controle(3),
      pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '30.00' }],
    };
    const concluir = (
      payload: Record<string, unknown> = cmd,
      headers = f.op.headers,
    ) => post(headers, f.url + '/conclusao', payload);
    const fechar = () =>
      post(f.admin.headers, f.base + '/caixas/' + f.caixaId + '/fechamento', {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('24.70'),
      });
    return { ...f, cmd, concluir, fechar };
  }

  async function desabilitar(empresaId: string, codigos: string[], versaoEsperada = '1') {
    const global = await session('SUPER_ADMIN', null);
    const response = await requisitar({
      method: 'PATCH',
      url: `/super-admin/empresas/${empresaId}/modulos`,
      headers: global.headers,
      payload: {
        versaoEsperada,
        justificativa: 'Desabilitação no checkpoint operacional',
        alteracoes: codigos.map((codigo) => ({ codigo, habilitado: false })),
      },
    });
    expect(response.statusCode, response.body).toBe(200);
  }

  it('mantém o PDV sem Clientes e protege cadastro, vínculos e replay', async () => {
    const f = await pronta();
    const editar = await f.abrir();
    const vinculo = cliente();
    const salvo = await f.vincular(editar, vinculo);
    expect(salvo.statusCode, salvo.body).toBe(200);
    const clienteId = salvo.json().venda.clienteId;

    await desabilitar(f.empresaId, ['ORDENS_SERVICO', 'CLIENTES']);
    const atual = await session('ADMINISTRADOR', f.empresaId);
    const novoOperador = await session('OPERACIONAL', f.empresaId, f.filialId);
    for (const resposta of [
      await post(atual.headers, f.vendas + '/clientes/busca', { cpf: vinculo.cpf }),
      await f.get(f.vendas + '?clienteId=' + clienteId, atual.headers),
      await f.vincular(editar, { ...vinculo, ...controle(2) }, atual.headers),
    ]) {
      expect(resposta.statusCode, resposta.body).toBe(403);
      expect(resposta.json().code).toBe('MODULE_DISABLED');
    }
    const anterior = await f.get(f.url);
    expect(anterior.json().cliente.cpf).toBe(vinculo.cpf);
    for (const resposta of [
      await f.get(f.url, atual.headers),
      await f.get(f.vendas, atual.headers),
    ]) {
      expect(resposta.statusCode, resposta.body).toBe(200);
      expect(resposta.body).not.toContain(clienteId);
      expect(resposta.body).not.toContain(vinculo.cpf);
    }

    const ligada = await f.concluir(f.cmd, atual.headers);
    expect(ligada.statusCode, ligada.body).toBe(200);
    expect(ligada.json().venda.clienteId).toBeNull();
    expect((await database.venda.findUniqueOrThrow({ where: { id: f.id } })).clienteId)
      .toBe(clienteId);
    const replay = await f.concluir(f.cmd, atual.headers);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toMatchObject({ repetida: true, venda: { clienteId: null } });
    const removida = await f.vincular(editar, { ...controle(2), documento: null }, atual.headers);
    expect(removida.statusCode, removida.body).toBe(200);

    const anonima = await post(novoOperador.headers, f.vendas, f.iniciar());
    expect(anonima.statusCode, anonima.body).toBe(201);
    const url = f.vendas + '/' + anonima.json().venda.id;
    const adicionar = await post(novoOperador.headers, url + '/itens', {
      ...f.item, ...controle(1),
    });
    expect(adicionar.statusCode, adicionar.body).toBe(201);
    const concluida = await post(novoOperador.headers, url + '/conclusao', {
      ...controle(2), pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '12.35' }],
    });
    expect(concluida.statusCode, concluida.body).toBe(200);
    expect(concluida.json().venda).toMatchObject({ clienteId: null, estado: 'CONCLUIDA' });
  });

  it('fixa a identificação do comprovante e a minimiza com Clientes desligado', async () => {
    const f = await pronta();
    expect((await f.concluir()).statusCode).toBe(200);
    const clienteId = (await f.get(f.url)).json().cliente.id;
    const alteracao = await requisitar({
      method: 'PATCH', url: `${f.base}/clientes/${clienteId}`, headers: f.admin.headers,
      payload: { versaoEsperada: 1, nome: 'Nome atualizado no cadastro' },
    });
    expect(alteracao.statusCode, alteracao.body).toBe(200);
    expect((await f.get(f.url)).json().cliente.nome).toBe('Nome atualizado no cadastro');
    const documento = await f.get(f.url + '/comprovante');
    expect(documento.statusCode, documento.body).toBe(200);
    expect(documento.json()).toMatchObject({ cliente: null, clienteId: null,
      identificacaoComprovante: { nome: 'Ana', documento: '529.982.247-25', origem: 'CONCLUSAO' } });
    await desabilitar(f.empresaId, ['ORDENS_SERVICO', 'CLIENTES']);
    const novo = await session('ADMINISTRADOR', f.empresaId);
    const minimizado = await f.get(f.url + '/comprovante', novo.headers);
    expect(minimizado.statusCode, minimizado.body).toBe(200);
    expect(minimizado.json().identificacaoComprovante).toEqual({
      nome: 'Ana', documento: '***.***.***-25', origem: 'CONCLUSAO',
    });
    const detalhe = await f.get(f.url, novo.headers);
    expect(detalhe.json()).toMatchObject({ cliente: null, clienteId: null });
    expect(detalhe.json()).not.toHaveProperty('identificacaoComprovante');
  });

  it('mantém caixa aberto e expira apenas reserva vencida após desabilitar Vendas e Caixa', async () => {
    const f = await carrinho();
    const adicionada = await f.adicionar();
    expect(adicionada.statusCode, adicionada.body).toBe(201);
    const outra = await f.abrir();
    const outraReserva = await f.adicionar(outra, { ...f.item, ...controle(1) });
    expect(outraReserva.statusCode, outraReserva.body).toBe(201);
    await desabilitar(f.empresaId, ['ORDENS_SERVICO', 'VENDAS_CAIXA']);
    const atual = await session('ADMINISTRADOR', f.empresaId);
    const detalheCaixa = f.base + '/caixas/' + f.caixaId;
    for (const resposta of [
      await f.get(f.url, atual.headers),
      await f.get(f.url + '/historico', atual.headers),
      await f.get(detalheCaixa, atual.headers),
      await post(atual.headers, f.vendas, f.iniciar()),
    ]) {
      expect(resposta.statusCode, resposta.body).toBe(403);
      expect(resposta.json().code).toBe('MODULE_DISABLED');
    }
    expect((await f.get(detalheCaixa, f.admin.headers)).json().estado).toBe('ABERTO');
    expect((await f.get(f.url)).json().estado).toBe('EM_ANDAMENTO');
    const job = processador();
    try {
      await f.vencer();
      expect(await job.executar()).toBe(1);
    } finally {
      await job.onModuleDestroy();
    }
    await f.saldo(2, 1);
    expect((await f.get(f.url)).json().estado).toBe('EXPIRADA');
    expect((await f.get(f.vendas + '/' + outra)).json().estado).toBe('EM_ANDAMENTO');
    expect(await database.caixaMovimento.count()).toBe(0);
    expect((await f.get(detalheCaixa, f.admin.headers)).json().estado).toBe('ABERTO');
  });

  it('MVP-21 consulta nomes, total histórico e documento completo com filtro de vendedor e isolamento', async () => {
    const f = await pronta();
    expect((await f.concluir()).statusCode).toBe(200);
    await database.usuario.update({ where: { id: f.op.user.id }, data: { nome: 'Vendedora histórica', filialId: f.filiais[1].id } });
    const leitor = await session('OPERACIONAL', f.empresaId, f.filialId);
    const consulta = await f.get(f.vendas + '?vendedorNome=HISTÓRICA&inicio=2000-01-01&fim=2099-12-31', leitor.headers);
    expect(consulta.statusCode, consulta.body).toBe(200);
    expect(consulta.json()).toMatchObject({ total: 1, resumo: { concluidas: 1, comDevolucao: 0, canceladas: 0 }, vendedores: expect.arrayContaining([expect.objectContaining({ nome: 'Vendedora histórica' })]), itens: [{ id: f.id, vendedor: { nome: 'Vendedora histórica' }, totalLiquido: '24.70', cliente: { cpf: '529.982.247-25' } }] });
    expect(consulta.body).not.toContain('52998224725');
    expect(consulta.body).not.toContain(f.op.user.email);
    const criadaEm = new Date(consulta.json().itens[0].criadaEm).toISOString();
    const dentroDoPeriodo = await f.get(
      f.vendas + '?inicioEm=' + criadaEm,
      leitor.headers,
    );
    const foraDoPeriodo = await f.get(
      f.vendas + '?fimAntesDe=' + criadaEm,
      leitor.headers,
    );
    expect(dentroDoPeriodo.statusCode, dentroDoPeriodo.body).toBe(200);
    expect(foraDoPeriodo.statusCode, foraDoPeriodo.body).toBe(200);
    expect(dentroDoPeriodo.json().itens).toEqual(expect.arrayContaining([expect.objectContaining({ id: f.id })]));
    expect(foraDoPeriodo.json().itens).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: f.id })]));
    expect((await f.get(f.vendas + '?vendedorNome=ausente', leitor.headers)).json().total).toBe(0);
    expect((await f.get(f.vendas + '?inicio=2000-01-01&fim=2000-01-02', leitor.headers)).json().total).toBe(0);
    const detalhe = await f.get(f.url, leitor.headers);
    expect(detalhe.statusCode, detalhe.body).toBe(200);
    expect(detalhe.json()).toMatchObject({
      vendedor: { nome: 'Vendedora histórica' },
      itens: [{ localId: expect.any(String), localDescricao: expect.any(String) }],
    });
    expect((await f.get(f.url + '/historico', leitor.headers)).json().itens[0].atorNome).toBe('Vendedora histórica');
    const outra = await loja();
    const indevida = await f.get(outra.vendas + '/' + f.id, outra.op.headers);
    expect(indevida.statusCode).toBe(404);
    await expect(runtime.query('SELECT * FROM public.korus_vendas_nomes_responsaveis()')).rejects.toMatchObject({ code: '42501' });
    const nomes = await withRuntimeContext(outra.empresaId, outra.filialId, outra.op.user.id, c => c.query('SELECT * FROM public.korus_vendas_nomes_responsaveis()'), 'OPERACIONAL');
    expect(nomes.rows).toEqual([]);
  });

  it('MVP-18 baixa, troco, fechamento e replay do operador sem custo', async () => {
    const f = await pronta();
    const r = await f.concluir();
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({
      venda: { versao: 4, estado: 'CONCLUIDA' },
      carrinho: { dinheiroRecebido: '30.00', troco: '5.30' },
      repetida: false,
    });
    await f.saldo(6, 0);
    const fechado = await f.fechar();
    expect(fechado.statusCode, fechado.body).toBe(201);
    expect((await f.concluir()).json()).toEqual({
      ...r.json(),
      repetida: true,
    });
    expect(
      (
        await database.caixaFechamentoContagem.findFirstOrThrow({
          where: { meio: 'DINHEIRO' },
        })
      ).esperado.toFixed(2),
    ).toBe('24.70');
    expect(
      await database.movimentoEstoque.count({ where: { vendaId: f.id } }),
    ).toBe(1);
    expect(
      await database.caixaMovimento.count({ where: { vendaId: f.id } }),
    ).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'CONCLUIR_VENDA' },
      }),
    ).toBe(1);
  });

  async function autorizarOs(
    f: Awaited<ReturnType<typeof loja>>,
    valorTotal: string,
  ) {
    const os = await post(f.op.headers, f.base + '/ordens-servico', {
      chaveIdempotencia: randomUUID(),
      cliente: { cpf: '52998224725', nome: 'Ana', telefone: '11987654321' },
      aparelho: {
        marca: 'Teste',
        modelo: 'Modelo',
        identificadores: [{ tipo: 'IMEI', valor: '490154203237518' }],
      },
      defeitoRelatado: 'Tela',
      checklist: [{ item: 'Tela', condicao: 'Trincada' }],
    });
    expect(os.statusCode, os.body).toBe(201);
    const id: string = os.json().ordemServico.id;
    const url = f.base + '/ordens-servico/' + id;
    const proposta = await post(f.admin.headers, url + '/propostas', {
      chaveIdempotencia: randomUUID(),
      tipo: 'PRECO_ACORDADO',
      diagnostico: 'Substituição',
      valorTotal,
    });
    expect(proposta.statusCode, proposta.body).toBe(201);
    const decisao = await post(f.op.headers, url + '/decisoes/presencial', {
      chaveIdempotencia: randomUUID(),
      numeroVersao: 1,
      tipo: 'AUTORIZADA',
      clienteIdentificacao: 'Ana',
      referenciaManifestacao: 'Presencial',
    });
    expect(decisao.statusCode, decisao.body).toBe(201);
    return { id, url };
  }

  it('MVP-18 segrega OS, venda, fundo e sangria e fecha pelos líquidos', async () => {
    const f = await pronta();
    const caixa = f.base + '/caixas/' + f.caixaId;
    const { url } = await autorizarOs(f, '10.00');
    const receber = async (
      path: string,
      data: Record<string, unknown>,
      headers = f.admin.headers,
    ) => {
      const r = await post(headers, path, {
        chaveIdempotencia: randomUUID(),
        ...data,
      });
      expect(r.statusCode, r.body).toBe(201);
    };
    await receber(
      url + '/pagamentos',
      { caixaId: f.caixaId, meio: 'DINHEIRO', valor: '2.00', numeroVersao: 1 },
      f.op.headers,
    );
    await receber(caixa + '/fundos', { valor: '1.00', motivo: 'Troco' });
    const cartao = {
      meio: 'CARTAO_CREDITO',
      valor: '5.00',
      confirmadoManualmente: true,
    };
    const r = await f.concluir({
      ...f.cmd,
      pagamentos: [
        { meio: 'PIX', valor: '4.70', confirmadoManualmente: true },
        { ...cartao, parcelas: 2 },
        { ...cartao, parcelas: 3 },
        { meio: 'DINHEIRO', valorRecebido: '8.00' },
        { meio: 'DINHEIRO', valorRecebido: '4.00' },
        { meio: 'DINHEIRO', valorRecebido: '1.00' },
      ],
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().carrinho).toMatchObject({
      dinheiroRecebido: '13.00',
      troco: '3.00',
      pagamentos: [
        { liquido: '4.70' },
        { parcelas: 2 },
        { parcelas: 3 },
        { liquido: '8.00' },
        { liquido: '2.00' },
        { liquido: '0.00', movimentoId: null },
      ],
    });
    expect(await database.pagamentoVenda.count()).toBe(6);
    await receber(caixa + '/sangrias', { valor: '12.00', motivo: 'Retirada' });
    const detalhe = (await f.get(caixa, f.admin.headers)).json();
    expect(detalhe.saldoDinheiro).toBe('1.00');
    await receber(caixa + '/fechamento', {
      contagens: { ...contagens('1.00'), PIX: '4.70', CARTAO_CREDITO: '10.00' },
    });
    const linhas = await database.caixaFechamentoContagem.findMany();
    expect(linhas).toHaveLength(4);
    expect(linhas.every((l) => l.diferenca.isZero())).toBe(true);
    expect(
      await database.caixaMovimento.count({
        where: { tipo: 'PAGAMENTO_VENDA' },
      }),
    ).toBe(5);
  });

  it('MVP-22 concilia duas vendas, sinal e saldo de OS, fundo, sangria e estorno no mesmo caixa', async () => {
    const f = await pronta('50.11');
    const caixa = f.base + '/caixas/' + f.caixaId;
    const os = await autorizarOs(f, '10.05');
    const dinheiro = await f.concluir();
    expect(dinheiro.statusCode, dinheiro.body).toBe(200);
    expect(dinheiro.json().carrinho).toMatchObject({
      dinheiroRecebido: '30.00',
      troco: '5.30',
    });

    const misturadaId = await f.abrir();
    const itemMisto = await f.adicionar(misturadaId, {
      ...f.item,
      ...controle(1),
    });
    expect(itemMisto.statusCode, itemMisto.body).toBe(201);
    const cmdMista = {
      ...controle(2),
      pagamentos: [
        { meio: 'DINHEIRO', valorRecebido: '2.31' },
        { meio: 'PIX', valor: '4.02', confirmadoManualmente: true },
        { meio: 'CARTAO_DEBITO', valor: '3.01', confirmadoManualmente: true },
        { meio: 'CARTAO_CREDITO', valor: '3.01', confirmadoManualmente: true, parcelas: 1 },
      ],
    };
    const pagarMista = () =>
      post(f.op.headers, f.vendas + '/' + misturadaId + '/conclusao', cmdMista);
    const mista = await pagarMista();
    expect(mista.statusCode, mista.body).toBe(200);
    expect(mista.json().venda.estado).toBe('CONCLUIDA');

    const receberOs = (meio: string, valor: string) => {
      const comando = {
        chaveIdempotencia: randomUUID(),
        caixaId: f.caixaId,
        numeroVersao: 1,
        meio,
        valor,
      };
      return () => post(f.op.headers, os.url + '/pagamentos', comando);
    };
    const receberSinal = receberOs('DINHEIRO', '2.02');
    const sinal = await receberSinal();
    expect(sinal.statusCode, sinal.body).toBe(201);
    expect(sinal.json()).toMatchObject({ totalPago: '2.02', saldoRestante: '8.03' });
    const receberSaldo = receberOs('PIX', '8.03');
    const saldo = await receberSaldo();
    expect(saldo.statusCode, saldo.body).toBe(201);
    expect(saldo.json()).toMatchObject({ totalPago: '10.05', saldoRestante: '0.00' });

    const sangria = await post(f.admin.headers, caixa + '/sangrias', {
      chaveIdempotencia: randomUUID(),
      valor: '12.04',
      motivo: 'Retirada',
    });
    expect(sangria.statusCode, sangria.body).toBe(201);
    const cmdDevolucao = {
      ...controle(4),
      caixaId: f.caixaId,
      justificativa: 'Devolução parcial',
      itens: [{ itemVendaId: f.itemId, quantidade: 1, resultado: 'PENDENTE_INSPECAO' }],
      estornos: [{
        pagamentoOriginalId: dinheiro.json().carrinho.pagamentos[0].id,
        valor: '12.35',
      }],
    };
    const devolver = () => post(f.admin.headers, f.url + '/devolucoes', cmdDevolucao);
    const devolucao = await devolver();
    expect(devolucao.statusCode, devolucao.body).toBe(201);
    expect(devolucao.json().venda.estado).toBe('DEVOLVIDA_PARCIAL');
    await f.saldo(5, 0);

    const fechamento = await post(f.admin.headers, caixa + '/fechamento', {
      chaveIdempotencia: randomUUID(),
      contagens: {
        DINHEIRO: '54.74',
        PIX: '12.07',
        CARTAO_DEBITO: '3.01',
        CARTAO_CREDITO: '3.01',
      },
    });
    expect(fechamento.statusCode, fechamento.body).toBe(201);
    const quadro = {
      DINHEIRO: { esperado: '54.75', contado: '54.74', diferenca: '-0.01' },
      PIX: { esperado: '12.05', contado: '12.07', diferenca: '0.02' },
      CARTAO_DEBITO: { esperado: '3.01', contado: '3.01', diferenca: '0.00' },
      CARTAO_CREDITO: { esperado: '3.01', contado: '3.01', diferenca: '0.00' },
    };
    expect(fechamento.json().fechamento.contagens).toEqual(quadro);

    for (const [repetir, original, campo] of [
      [f.concluir, dinheiro, 'repetida'],
      [pagarMista, mista, 'repetida'],
      [receberSinal, sinal, 'repetido'],
      [receberSaldo, saldo, 'repetido'],
      [devolver, devolucao, 'repetida'],
    ] as const) {
      const replay = await repetir();
      expect(replay.statusCode, replay.body).toBe(original.statusCode);
      expect(replay.json()).toEqual({ ...original.json(), [campo]: true });
    }

    const consultaOs = await f.get(os.url + '/pagamentos');
    expect(consultaOs.statusCode, consultaOs.body).toBe(200);
    expect(consultaOs.json()).toMatchObject({ totalPago: '10.05', saldoRestante: '0.00' });
    expect(consultaOs.json().pagamentos).toHaveLength(2);
    expect(consultaOs.json().pagamentos).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: sinal.json().pagamento.id }),
      expect.objectContaining({ id: saldo.json().pagamento.id }),
    ]));
    const consultaCaixa = await f.get(caixa, f.admin.headers);
    expect(consultaCaixa.statusCode, consultaCaixa.body).toBe(200);
    const extrato = consultaCaixa.json();
    expect(extrato).toMatchObject({
      estado: 'FECHADO',
      fundoInicial: '50.11',
      vendasLiquidas: '24.70',
      fechamento: { contagens: quadro },
    });
    const movimentos = extrato.movimentos.map((m: {
      tipo: string;
      meio: string;
      valor: string;
      vendaId?: string;
      ordemServicoId: string | null;
    }) => [m.tipo, m.meio, m.valor, m.vendaId ?? null, m.ordemServicoId]);
    expect(movimentos).toHaveLength(10);
    expect(movimentos).toEqual(expect.arrayContaining([
      ['FUNDO', 'DINHEIRO', '50.11', null, null],
      ['PAGAMENTO_VENDA', 'DINHEIRO', '24.70', f.id, null],
      ['PAGAMENTO_VENDA', 'DINHEIRO', '2.31', misturadaId, null],
      ['PAGAMENTO_VENDA', 'PIX', '4.02', misturadaId, null],
      ['PAGAMENTO_VENDA', 'CARTAO_DEBITO', '3.01', misturadaId, null],
      ['PAGAMENTO_VENDA', 'CARTAO_CREDITO', '3.01', misturadaId, null],
      ['PAGAMENTO_OS', 'DINHEIRO', '2.02', null, os.id],
      ['PAGAMENTO_OS', 'PIX', '8.03', null, os.id],
      ['SANGRIA', 'DINHEIRO', '12.04', null, null],
      ['ESTORNO_VENDA', 'DINHEIRO', '12.35', f.id, null],
    ]));

    await desabilitar(f.empresaId, ['ORDENS_SERVICO']);
    const semOs = await session('ADMINISTRADOR', f.empresaId);
    const extratoReduzido = await f.get(caixa, semOs.headers);
    expect(extratoReduzido.statusCode, extratoReduzido.body).toBe(200);
    expect(extratoReduzido.body).not.toContain(os.id);
    expect(extratoReduzido.json()).toMatchObject({
      vendasLiquidas: '24.70',
      fechamento: { contagens: quadro },
      movimentos: expect.arrayContaining([
        expect.objectContaining({ tipo: 'PAGAMENTO_OS', valor: '2.02', ordemServicoId: null }),
        expect.objectContaining({ tipo: 'PAGAMENTO_OS', valor: '8.03', ordemServicoId: null }),
      ]),
    });
    expect(await database.caixaMovimento.count({ where: { osId: os.id } })).toBe(2);

    await desabilitar(f.empresaId, ['VENDAS_CAIXA'], '2');
    const apenasEstoque = await session('ADMINISTRADOR', f.empresaId);
    const historico = f.base + '/estoque/movimentos?produtoId=' + f.produtoId;
    const anterior = await f.get(historico, f.admin.headers);
    expect(anterior.json().itens).toEqual(expect.arrayContaining([
      expect.objectContaining({ vendaId: f.id, quantidade: 2 }),
    ]));
    const atual = await f.get(historico, apenasEstoque.headers);
    expect(atual.statusCode, atual.body).toBe(200);
    expect(atual.body).not.toContain(f.id);
    expect(atual.body).not.toContain(misturadaId);
    expect(atual.json().itens).toEqual(expect.arrayContaining([
      expect.objectContaining({ tipo: 'SAIDA', quantidade: 2 }),
    ]));
  }, 15000);

  it('MVP-18 vários itens no mesmo saldo e custo histórico exclusivo do administrador', async () => {
    const f = await pronta();
    await database.produto.update({
      where: { id: f.produtoId },
      data: { precoCusto: '7.12' },
    });
    const incluir = await f.adicionar(f.id, { ...f.item, ...controle(3) });
    expect(incluir.statusCode, incluir.body).toBe(201);
    const cmd = {
      ...controle(4),
      pagamentos: [
        { meio: 'CARTAO_DEBITO', confirmadoManualmente: true, valor: '37.05' },
      ],
    };
    const r = await f.concluir(cmd);
    expect(r.statusCode, r.body).toBe(200);
    await f.saldo(5, 0);
    expect(
      await database.movimentoEstoque.count({ where: { vendaId: f.id } }),
    ).toBe(2);
    await database.produto.update({
      where: { id: f.produtoId },
      data: { precoCusto: '8.00' },
    });
    expect((await f.get(f.url, f.admin.headers)).json().itens).toMatchObject([
      { precoCusto: '7.12' },
      { precoCusto: '7.12' },
    ]);
    for (const res of [
      r,
      await f.concluir(cmd),
      await f.get(f.url),
      await f.get(f.url + '/historico'),
    ]) {
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toMatch(/precoCusto|7\.12|52998224725/);
    }
    await withRuntimeContext(
      f.empresaId,
      f.filialId,
      f.op.user.id,
      async (c) => {
        expect(
          (await c.query('SELECT * FROM custos_itens_venda')).rowCount,
        ).toBe(0);
        expect(
          (await c.query('UPDATE vendas SET versao=versao+1')).rowCount,
        ).toBe(0);
        expect(
          (await c.query('UPDATE itens_venda SET liquido=0')).rowCount,
        ).toBe(0);
        expect(
          (await c.query('UPDATE reservas_venda SET quantidade=1')).rowCount,
        ).toBe(0);
      },
      'OPERACIONAL',
    );
    await withRuntimeContext(
      f.empresaId,
      f.filialId,
      f.admin.user.id,
      async (c) => {
        await c.query(
          "SELECT set_config('app.current_access','READ_ONLY',true),set_config('app.current_filial_id','',true)",
        );
        expect((await c.query('SELECT * FROM pagamentos_venda')).rowCount).toBe(
          1,
        );
        expect(
          (await c.query('SELECT * FROM custos_itens_venda')).rowCount,
        ).toBe(2);
      },
    );
  });

  it('MVP-18 desconto integral aprovado conclui sem movimentos e preserva decisão após revisão', async () => {
    const f = await comercial();
    expect(
      (await f.ajustar({ ...f.ajuste(), valor: '100.00' })).statusCode,
    ).toBe(200);
    const id = (await f.solicitar()).json().carrinho.aprovacaoId;
    expect((await f.decidir(id)).statusCode).toBe(200);
    expect(
      (await f.vincular(f.id, { ...cliente(), ...controle(5) })).statusCode,
    ).toBe(200);
    const cmd = { ...controle(6), pagamentos: [] };
    const r = await post(f.op.headers, f.url + '/conclusao', cmd);
    expect(r.statusCode, r.body).toBe(200);
    expect(await database.pagamentoVenda.count()).toBe(0);
    expect(await database.caixaMovimento.count()).toBe(0);
    await f.saldo(6, 0);
    expect((await f.politica(f.limites())).statusCode).toBe(200);
    expect((await f.detalhe()).comercial).toMatchObject({
      aprovacaoId: id,
      estadoAprovacao: 'APROVADA',
      totalLiquido: '0.00',
      politica: { versao: 0 },
    });
    expect((await f.fila('?estado=APROVADA')).json().total).toBe(1);
    expect((await f.fila('?estado=INVALIDADA')).json().total).toBe(0);
  });

  it('MVP-18 consome apenas UUIDs reservados e conserva IMEIs e rateio histórico', async () => {
    const f = await pronta();
    const produto = await post(f.admin.headers, f.base + '/produtos', {
      nome: 'Aparelho',
      precoVenda: '1.00',
      controleEstoque: 'UNIDADES',
      categoriaId: f.categoria.id,
    });
    const produtoId = produto.json().id;
    const imeis = ['490154203237518', '356938035643809'];
    const ids: string[] = [];
    for (const imei of imeis) {
      const r = await post(f.admin.headers, f.base + '/unidades-fisicas', {
        produtoId,
        imeis: [imei],
      });
      expect(r.statusCode, r.body).toBe(201);
      ids.push(r.json().id);
    }
    const url = f.base + '/estoque/reconciliacao/' + produtoId;
    const diagnostico = (await f.get(url, f.admin.headers)).json();
    const rc = await post(f.admin.headers, url, {
      base: diagnostico.base,
      chaveIdempotencia: randomUUID(),
      justificativa: 'Conferência',
      naoEncontradas: [],
      locais: [
        { localId: f.localId, contagem: 2, unidadesIds: ids, novas: [] },
      ],
    });
    expect(rc.statusCode, rc.body).toBe(201);
    const incluir = await f.adicionar(f.id, {
      ...f.item,
      ...controle(3),
      produtoId,
      quantidade: 2,
      unidadesIds: ids,
    });
    expect(incluir.statusCode, incluir.body).toBe(201);
    const r = await f.concluir({ ...f.cmd, versaoEsperada: 4 });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.body).not.toContain(imeis[0]);
    expect((await f.detalhe()).itens[1].unidadesIds).toEqual([...ids].sort());
    expect(
      await database.itemVendaUnidade.count({ where: { liquido: 1 } }),
    ).toBe(2);
    expect(
      await database.unidadeFisica.count({
        where: {
          id: { in: ids },
          classificacaoAtual: null,
          localAtualId: null,
        },
      }),
    ).toBe(2);
    expect(
      (
        await database.movimentoEstoque.findFirstOrThrow({
          where: { vendaId: f.id, produtoId },
        })
      ).unidadesIds,
    ).toEqual([...ids].sort());
    expect(
      await database.identificadorImei.count({
        where: { imei: { in: imeis } },
      }),
    ).toBe(2);
  });

  // A conexão de controle mantém uma barreira até observar a cadeia de
  // bloqueios no servidor. Nenhum sleep determina a ordem dos concorrentes.

  async function vendida() {
    const f = await pronta();
    const r = await f.concluir();
    expect(r.statusCode, r.body).toBe(200);
    const pagamentoOriginalId = r.json().carrinho.pagamentos[0].id as string;
    const item = {
      itemVendaId: f.itemId,
      quantidade: 1,
      resultado: 'PENDENTE_INSPECAO',
    };
    const apta = {
      ...item,
      resultado: 'APTO_REVENDA',
      condicao: 'Íntegra',
      destinacao: 'Loja',
      localId: f.localId,
    };
    const devolucao = (v = 4) => ({
      ...controle(v),
      caixaId: f.caixaId,
      justificativa: 'Revisão',
      itens: [item],
      estornos: [{ pagamentoOriginalId, valor: '12.35' }],
    });
    const cancelamento = {
      ...controle(4),
      caixaId: f.caixaId,
      justificativa: 'Correção',
      destinacoes: [{ ...item, quantidade: 2 }],
      estornos: [{ pagamentoOriginalId, valor: '24.70' }],
    };
    const enviar = (
      rota: string,
      payload: Record<string, unknown>,
      headers = f.admin.headers,
    ) => post(headers, f.url + '/' + rota, payload);
    return {
      ...f,
      itemPos: item,
      apta,
      devolucao,
      cancelamento,
      enviar,
      pagamentoOriginalId,
    };
  }

  function auditarPosVendaSql(
    c: PoolClient,
    f: Awaited<ReturnType<typeof vendida>>,
    acao: string,
    entidade: string,
    id: string,
    depois: object = {},
  ) {
    return c.query(
      `INSERT INTO eventos_auditoria (id, ator_tipo, ator_usuario_id, empresa_id, filial_id,
        acao, entidade, entidade_id, resultado, escopo, depois)
      VALUES ($1,'USUARIO',$2,$3,$4,$5,$6,$7,'SUCESSO','OPERACIONAL',$8)`,
      [
        randomUUID(),
        f.admin.user.id,
        f.empresaId,
        f.filialId,
        acao,
        entidade,
        id,
        depois,
      ],
    );
  }

  function gravarReciboPosVendaSql(
    c: PoolClient,
    f: Awaited<ReturnType<typeof vendida>>,
    vendaId: string,
    versao: number,
    acao: string,
    hash: string,
    operacaoId: string,
    alteracoes = {},
  ) {
    return c.query(
      `INSERT INTO chaves_vendas (empresa_id, filial_id, ator_usuario_id, venda_id,
        chave_idempotencia, hash_conteudo, acao, versao, estado, cliente_id, expira_em, resultado)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8,estado,cliente_id,expira_em,public.korus_recibo_pos_venda($9) || $10::jsonb
      FROM vendas WHERE id=$4`,
      [
        f.empresaId,
        f.filialId,
        f.admin.user.id,
        vendaId,
        randomUUID(),
        hash,
        acao,
        versao,
        operacaoId,
        alteracoes,
      ],
    );
  }

  it('MVP-19 devoluções sucessivas, pendência, inspeção única e replay após fechamento', async () => {
    const f = await vendida();
    const d = f.devolucao();
    const a = await f.enviar('devolucoes', d);
    expect(a.statusCode, a.body).toBe(201);
    expect(a.json().venda).toMatchObject({
      estado: 'DEVOLVIDA_PARCIAL',
      versao: 5,
    });
    await f.saldo(6, 0);
    expect(
      (await f.enviar('cancelamento', { ...f.cancelamento, ...controle(5) }))
        .statusCode,
    ).toBe(409);
    const b = await f.enviar('devolucoes', {
      ...f.devolucao(5),
      itens: [f.apta],
    });
    expect(b.statusCode, b.body).toBe(201);
    await f.saldo(7, 0);
    const rota = 'devolucoes/' + a.json().posVenda.operacaoId + '/inspecoes';
    const comando = { ...controle(6), itens: [f.apta] };
    const c = await f.enviar(rota, comando);
    expect(c.statusCode, c.body).toBe(201);
    expect(c.json().venda).toMatchObject({
      estado: 'DEVOLVIDA_INTEGRAL',
      versao: 7,
    });
    expect(
      (await f.enviar(rota, { ...comando, ...controle(7) })).statusCode,
    ).toBe(409);
    await f.saldo(8, 0);
    const detalhe = await f.detalhe();
    expect(detalhe).toMatchObject({
      troco: '5.30',
      dinheiroRecebido: '30.00',
      pagamentos: [{ estornado: '24.70', remanescente: '0.00' }],
      rateios: [{ devolvida: 2, remanescente: 0 }],
    });
    expect(JSON.stringify(detalhe)).not.toContain('precoCusto');
    expect((await f.get(f.url + '/devolucoes?limite=1')).json()).toMatchObject({
      total: 2,
      itens: [{ itens: [{ pendente: 0 }] }],
    });
    expect((await f.fechar()).statusCode).toBe(201);
    expect((await f.enviar('devolucoes', d)).json()).toEqual({
      ...a.json(),
      repetida: true,
    });
    expect((await f.enviar(rota, comando)).json()).toEqual({
      ...c.json(),
      repetida: true,
    });
    expect(
      (await f.enviar('devolucoes', { ...d, justificativa: 'Outra' }))
        .statusCode,
    ).toBe(409);
    expect(await database.estornoVenda.count()).toBe(2);
  });

  it('MVP-19 cancela integralmente e resolve inspeção inapta sem nova saída financeira', async () => {
    const f = await vendida();
    expect(
      (
        await f.enviar('cancelamento', {
          ...f.cancelamento,
          justificativa: ' ',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await f.enviar('cancelamento', f.cancelamento, f.op.headers)).statusCode,
    ).toBe(403);
    const r = await f.enviar('cancelamento', f.cancelamento);
    expect(r.statusCode, r.body).toBe(200);
    const ins = await f.enviar('cancelamento/inspecoes', {
      ...controle(5),
      itens: [
        {
          ...f.itemPos,
          quantidade: 2,
          resultado: 'NAO_APTO_REVENDA',
          condicao: 'Dano',
          destinacao: 'Separada',
        },
      ],
    });
    expect(ins.statusCode, ins.body).toBe(201);
    expect(ins.json().venda).toMatchObject({ estado: 'CANCELADA', versao: 6 });
    await f.saldo(6, 0);
    expect(await database.estornoVenda.count()).toBe(1);
  });

  it('MVP-19 separa meios, troco, saldo físico e esperado negativo em outro caixa após expiração', async () => {
    const f = await pronta();
    await prazoCurto(f.id);
    const r = await f.concluir({
      ...controle(3),
      pagamentos: [
        { meio: 'PIX', valor: '12.35', confirmadoManualmente: true },
        { meio: 'DINHEIRO', valorRecebido: '20.00' },
        { meio: 'DINHEIRO', valorRecebido: '1.00' },
      ],
    });
    expect(r.statusCode, r.body).toBe(200);
    const [pix, dinheiro, zero] = r.json().carrinho.pagamentos;
    expect(zero.liquido).toBe('0.00');
    await esperarPrazo(f.id);
    const fechar = await f.fechar();
    expect(fechar.statusCode, fechar.body).toBe(201);
    const antes = await database.caixaFechamentoContagem.findMany({
      where: { caixaId: f.caixaId },
      orderBy: { meio: 'asc' },
    });
    const caixaId = (
      await post(f.admin.headers, f.base + '/caixas', {
        chaveIdempotencia: randomUUID(),
        fundoInicial: '0.00',
      })
    ).json().caixa.id;
    const devolver = (p: string, confirmado = false) =>
      post(f.admin.headers, f.url + '/devolucoes', {
        ...controle(4),
        caixaId,
        justificativa: 'Retorno',
        itens: [
          {
            itemVendaId: f.itemId,
            quantidade: 1,
            resultado: 'PENDENTE_INSPECAO',
          },
        ],
        estornos: [
          {
            pagamentoOriginalId: p,
            valor: '12.35',
            ...(confirmado ? { confirmadoManualmente: true } : {}),
          },
        ],
      });
    expect((await devolver(zero.id)).statusCode).toBe(409);
    expect((await devolver(dinheiro.id)).statusCode).toBe(409);
    expect((await devolver(pix.id)).statusCode).toBe(400);
    const ok = await devolver(pix.id, true);
    expect(ok.statusCode, ok.body).toBe(201);
    const url = f.base + '/caixas/' + caixaId;
    expect((await f.get(url, f.admin.headers)).json()).toMatchObject({
      saldoDinheiro: '0.00',
      vendasLiquidas: '-12.35',
    });
    const pagina = (
      await f.get(f.base + '/caixas?pagina=1', f.admin.headers)
    ).json();
    expect(
      pagina.itens.find((i: { id: string }) => i.id === caixaId).vendasLiquidas,
    ).toBe('-12.35');
    const fim = await post(f.admin.headers, url + '/fechamento', {
      chaveIdempotencia: randomUUID(),
      contagens: contagens('0.00'),
    });
    expect(fim.statusCode, fim.body).toBe(201);
    expect(
      (await f.get(url, f.admin.headers)).json().fechamento.contagens.PIX,
    ).toMatchObject({ esperado: '-12.35', diferenca: '12.35' });
    expect(
      await database.caixaFechamentoContagem.findMany({
        where: { caixaId: f.caixaId },
        orderBy: { meio: 'asc' },
      }),
    ).toEqual(antes);
  }, 15000);

  it('MVP-19 líquido zero exige caixa aberto sem criar pagamento ou movimento', async () => {
    const f = await comercial();
    await f.ajustar({ ...f.ajuste(), valor: '100.00' });
    const id = (await f.solicitar()).json().carrinho.aprovacaoId;
    await f.decidir(id);
    await f.vincular(f.id, { ...cliente(), ...controle(5) });
    expect(
      (
        await post(f.op.headers, f.url + '/conclusao', {
          ...controle(6),
          pagamentos: [],
        })
      ).statusCode,
    ).toBe(200);
    const enviar = (caixaId: string) =>
      post(f.admin.headers, f.url + '/cancelamento', {
        ...controle(7),
        caixaId,
        justificativa: 'Sem cobrança',
        destinacoes: [
          {
            itemVendaId: f.itemId,
            quantidade: 2,
            resultado: 'PENDENTE_INSPECAO',
          },
        ],
        estornos: [],
      });
    expect((await enviar(randomUUID())).statusCode).toBe(409);
    const ok = await enviar(f.caixaId);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(await database.caixaMovimento.count()).toBe(0);
    expect(await database.pagamentoVenda.count()).toBe(0);
    expect(await database.estornoVenda.count()).toBe(0);
  });

  it.each(['devolucao', 'cancelamento', 'replay', 'fechamento', 'sangria'])(
    'MVP-19 serializa devolução com %s',
    async (caso) => {
      const f = await vendida(),
        d = f.devolucao();
      await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
        const primeira = f.enviar('devolucoes', d);
        const dono = await esperarBloqueio(pid);
        const segunda =
          caso === 'cancelamento'
            ? f.enviar('cancelamento', f.cancelamento)
            : caso === 'fechamento'
              ? f.fechar()
              : caso === 'sangria'
                ? post(
                    f.admin.headers,
                    f.base + '/caixas/' + f.caixaId + '/sangrias',
                    {
                      chaveIdempotencia: randomUUID(),
                      valor: '15.00',
                      motivo: 'Retirada',
                    },
                  )
                : f.enviar('devolucoes', caso === 'replay' ? d : f.devolucao());
        await esperarBloqueio(dono);
        await confirmar();
        const [a, b] = await Promise.all([primeira, segunda]);
        expect(a.statusCode, a.body).toBe(201);
        expect(b.statusCode, b.body).toBe(
          caso === 'fechamento' || caso === 'replay' ? 201 : 409,
        );
        expect(await database.estornoVenda.count()).toBe(1);
      });
    },
  );

  it('MVP-19 SQL e HTTP bloqueiam produto antes do caixa em vendas distintas', async () => {
    const f = await vendida();
    const vendaId = await f.abrir();
    const item = await f.adicionar(vendaId, {
      ...f.item,
      ...controle(1),
      quantidade: 2,
    });
    expect(item.statusCode, item.body).toBe(201);
    expect(
      (await f.vincular(vendaId, { ...cliente(), ...controle(2) })).statusCode,
    ).toBe(200);
    const concluida = await post(
      f.op.headers,
      f.vendas + '/' + vendaId + '/conclusao',
      { ...f.cmd, ...controle(3) },
    );
    expect(concluida.statusCode, concluida.body).toBe(200);
    const pagamentoId = concluida.json().carrinho.pagamentos[0].id as string;
    const original = await database.pagamentoVenda.findUniqueOrThrow({
      where: { id: pagamentoId },
    });
    const operacaoId = randomUUID(),
      estornoId = randomUUID(),
      movimentoId = randomUUID();
    const chave = randomUUID(),
      hash = 'b'.repeat(64),
      acao = 'DEVOLVER_VENDA';

    await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
      const sql = withRuntimeContext(
        f.empresaId,
        f.filialId,
        f.admin.user.id,
        async (tx) => {
          const escopo = [f.empresaId, f.filialId, vendaId, operacaoId];
          const financeiro = [
            f.empresaId,
            f.filialId,
            f.caixaId,
            f.admin.user.id,
            chave,
          ];
          await tx.query(
            `INSERT INTO operacoes_pos_venda
          (empresa_id, filial_id, venda_id, id, ator_usuario_id, caixa_id, acao, versao, justificativa)
          VALUES ($1,$2,$3,$4,$5,$6,'DEVOLVER_VENDA',5,'Devolução')`,
            [...escopo, f.admin.user.id, f.caixaId],
          );
          await tx.query(
            `INSERT INTO itens_pos_venda (empresa_id, filial_id, venda_id, operacao_id,
          id, item_venda_id, produto_id, quantidade, valor) VALUES ($1,$2,$3,$4,$5,$6,$7,1,12.35)`,
            [...escopo, randomUUID(), item.json().carrinho.itemId, f.produtoId],
          );
          await tx.query(
            `INSERT INTO chaves_caixa (empresa_id, filial_id, caixa_id, ator_usuario_id,
          chave_idempotencia, tipo, hash_conteudo) VALUES ($1,$2,$3,$4,$5,'ESTORNO_VENDA',$6)`,
            [...financeiro, hash],
          );
          await tx.query(
            `INSERT INTO caixa_movimentos (empresa_id, filial_id, caixa_id, ator_usuario_id,
          chave_idempotencia, tipo, id, venda_id, meio, valor) VALUES ($1,$2,$3,$4,$5,'ESTORNO_VENDA',$6,$7,'DINHEIRO',12.35)`,
            [...financeiro, movimentoId, vendaId],
          );
          await tx.query(
            `UPDATE chaves_caixa SET resultado=$2 WHERE chave_idempotencia=$1`,
            [chave, { pagamentoId, movimentoId, vendaId, operacaoId }],
          );
          await tx.query(
            `INSERT INTO estornos_venda (empresa_id, filial_id, venda_id, operacao_id, id,
          pagamento_id, movimento_original_id, movimento_id, caixa_id, meio, valor, confirmado_manualmente)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'DINHEIRO',12.35,false)`,
            [
              ...escopo,
              estornoId,
              pagamentoId,
              original.movimentoId,
              movimentoId,
              f.caixaId,
            ],
          );
          await auditarPosVendaSql(
            tx,
            f,
            'ESTORNO_VENDA',
            'ESTORNO_VENDA',
            estornoId,
          );
          await tx.query(
            "UPDATE vendas SET versao=5, estado='DEVOLVIDA_PARCIAL' WHERE id=$1",
            [vendaId],
          );
          await gravarReciboPosVendaSql(
            tx,
            f,
            vendaId,
            5,
            acao,
            hash,
            operacaoId,
          );
          await auditarPosVendaSql(tx, f, acao, 'VENDA', vendaId, {
            operacaoId,
          });
        },
      );
      const resultadoSql = Promise.allSettled([sql]);
      let http: ReturnType<typeof f.enviar> | undefined;
      try {
        const dono = await esperarBloqueio(pid);
        http = f.enviar('devolucoes', { ...f.devolucao(), itens: [f.apta] });
        await esperarBloqueio(dono);
      } finally {
        await confirmar();
        await resultadoSql;
        if (http) await http;
      }
      await sql;
      const resposta = await http!;
      expect(resposta.statusCode, resposta.body).toBe(201);
    });
    expect(await database.estornoVenda.count()).toBe(2);
    expect(
      await database.venda.findUniqueOrThrow({ where: { id: vendaId } }),
    ).toMatchObject({ versao: 5 });
    await f.saldo(5, 0);
  });

  it('MVP-19 inspeções concorrentes não duplicam a entrada', async () => {
    const f = await vendida();
    await f.enviar('cancelamento', f.cancelamento);
    const resolver = () =>
      f.enviar('cancelamento/inspecoes', {
        ...controle(5),
        itens: [{ ...f.apta, quantidade: 2 }],
      });
    await barreira(
      'SELECT id FROM produtos WHERE id=$1 FOR UPDATE',
      f.produtoId,
      async (pid, confirmar) => {
        const primeira = resolver();
        const dono = await esperarBloqueio(pid);
        const segunda = resolver();
        await esperarBloqueio(dono);
        await confirmar();
        expect((await primeira).statusCode).toBe(201);
        expect((await segunda).statusCode).toBe(409);
      },
    );
    await f.saldo(8, 0);
    expect(await database.inspecaoVenda.count()).toBe(1);
  });

  it.each([
    'sem entrada',
    'entrada incorreta',
    'parcial antes',
    'parcial depois',
    'crédito manual duplicado',
    'entrada duplicada',
    'recibo com valores divergentes',
    'recibo com inspeção adulterada',
    'recibo com campos extras',
    'rollback',
    'legítima',
  ])('MVP-19 reposição quantitativa pelo runtime: %s', async (caso) => {
    const f = await vendida();
    const reserva = await f.abrir();
    expect(
      (await f.adicionar(reserva, { ...f.item, ...controle(1) })).statusCode,
    ).toBe(201);
    const cancelada = await f.enviar('cancelamento', f.cancelamento);
    expect(cancelada.statusCode, cancelada.body).toBe(200);
    const origemId = cancelada.json().posVenda.operacaoId as string;
    const item = await database.itemPosVenda.findFirstOrThrow({
      where: { operacaoId: origemId },
    });
    const operacao = randomUUID(),
      inspecao = randomUUID(),
      movimento = randomUUID();
    const hash = 'a'.repeat(64);
    const antes = await database.eventoAuditoria.count();
    const escrever = withRuntimeContext(
      f.empresaId,
      f.filialId,
      f.admin.user.id,
      async (c) => {
        const escopo = [f.empresaId, f.filialId, f.admin.user.id, f.id];
        if (caso === 'legítima') {
          const banco = await c.query(
            "SELECT current_user, current_setting('server_version_num')::int / 10000 AS versao",
          );
          expect(banco.rows).toEqual([
            { current_user: 'korus_runtime', versao: 18 },
          ]);
        }
        const auditar = (
          acao: string,
          entidade: string,
          id: string,
          depois?: object,
        ) => auditarPosVendaSql(c, f, acao, entidade, id, depois);
        const creditoLocal = () =>
          c.query(
            'UPDATE saldos_locais SET quantidade=quantidade+1 WHERE produto_id=$1 AND local_id=$2',
            [f.produtoId, f.localId],
          );
        const creditoAgregado = () =>
          c.query(
            "UPDATE saldos_estoque SET quantidade_disponivel=quantidade_disponivel+1 WHERE produto_id=$1 AND classificacao='PROPRIO_LOJA'",
            [f.produtoId],
          );
        const entradaSql = (
          id: string,
          quantidade: number,
          ignorarDuplicata = false,
        ) =>
          c.query(
            `INSERT INTO movimentos_estoque (empresa_id, filial_id, ator_usuario_id, id,
             inspecao_venda_id, operacao_vinculada_id, produto_id, local_id, tipo, classificacao,
             sentido, quantidade, origem, chave_idempotencia, hash_conteudo, disponivel_anterior, disponivel_posterior)
           VALUES ($1,$2,$3,$4,$5,$5,$6,$7,'ENTRADA','PROPRIO_LOJA','AUMENTO',$8,'Pós-venda',$9,$10,0,$8)
           ${ignorarDuplicata ? 'ON CONFLICT (inspecao_venda_id) DO NOTHING' : ''}`,
            [
              ...escopo.slice(0, 3),
              id,
              inspecao,
              f.produtoId,
              f.localId,
              quantidade,
              randomUUID(),
              hash,
            ],
          );
        await c.query(
          `INSERT INTO operacoes_pos_venda
          (empresa_id, filial_id, ator_usuario_id, venda_id, id, origem_id, acao, versao)
          VALUES ($1,$2,$3,$4,$5,$6,'INSPECIONAR_VENDA',6)`,
          [...escopo, operacao, origemId],
        );
        await c.query(
          `INSERT INTO inspecoes_venda (empresa_id, filial_id, venda_id, id, operacao_id,
          item_pos_venda_id, local_id, quantidade, resultado, condicao, destinacao)
          VALUES ($1,$2,$3,$4,$5,$6,$7,1,'APTO_REVENDA','Íntegra','Loja')`,
          [
            f.empresaId,
            f.filialId,
            f.id,
            inspecao,
            operacao,
            item.id,
            f.localId,
          ],
        );
        if (caso === 'parcial antes' || caso === 'crédito manual duplicado')
          await creditoLocal();
        if (caso === 'crédito manual duplicado') await creditoAgregado();
        if (caso !== 'sem entrada') {
          await entradaSql(movimento, caso === 'entrada incorreta' ? 2 : 1);
          await auditar(
            'REGISTRAR_ENTRADA_ESTOQUE',
            'MOVIMENTO_ESTOQUE',
            movimento,
          );
        }
        if (caso === 'parcial depois') await creditoAgregado();
        if (caso === 'entrada duplicada') await entradaSql(randomUUID(), 1);
        if (caso === 'legítima')
          expect((await entradaSql(randomUUID(), 1, true)).rowCount).toBe(0);
        await auditar('INSPECIONAR_ITEM_VENDA', 'INSPECAO_VENDA', inspecao);
        await c.query('UPDATE vendas SET versao=6 WHERE id=$1', [f.id]);
        const alteracoes: Record<string, object> = {
          'recibo com valores divergentes': { total: '9.99', caixaId: f.caixaId },
          'recibo com inspeção adulterada': { inspecoes: [{ id: inspecao, quantidade: 99, movimentoId: randomUUID() }] },
          'recibo com campos extras': { versao: 99, estado: 'CONCLUIDA', observacao: 'texto arbitrário' },
        };
        await gravarReciboPosVendaSql(
          c,
          f,
          f.id,
          6,
          'INSPECIONAR_VENDA',
          hash,
          operacao,
          alteracoes[caso],
        );
        if (caso === 'rollback') {
          const saldos = await c.query(
            `SELECT l.quantidade, e.quantidade_disponivel, e.quantidade_reservada
            FROM saldos_locais l JOIN saldos_estoque e USING (empresa_id, filial_id, produto_id)
            WHERE l.produto_id=$1 AND l.local_id=$2 AND e.classificacao='PROPRIO_LOJA'`,
            [f.produtoId, f.localId],
          );
          expect(saldos.rows).toEqual([
            {
              quantidade: 7,
              quantidade_disponivel: 6,
              quantidade_reservada: 1,
            },
          ]);
        } else {
          await auditar('INSPECIONAR_VENDA', 'VENDA', f.id, {
            operacaoId: operacao,
          });
        }
      },
    );

    if (caso === 'legítima') {
      await escrever;
      await f.saldo(6, 1);
      expect(
        await database.saldoLocal.findFirstOrThrow({
          where: { localId: f.localId, produtoId: f.produtoId },
        }),
      ).toMatchObject({ quantidade: 7 });
      expect(
        await database.movimentoEstoque.findUniqueOrThrow({
          where: { id: movimento },
        }),
      ).toMatchObject({
        disponivelAnterior: 5,
        disponivelPosterior: 6,
        reservadoPosterior: 1,
      });
      expect((await f.detalhe()).posVenda[0].itens[0].pendente).toBe(1);
    } else {
      await expect(escrever).rejects.toMatchObject({
        code: caso === 'entrada duplicada' ? '23505' : '23514',
        ...(caso.startsWith('recibo') ? { message: 'Recibo incompatível com efeitos do pós-venda' } : {}),
      });
      await f.saldo(5, 1);
      expect(await database.eventoAuditoria.count()).toBe(antes);
      expect(
        await database.movimentoEstoque.count({
          where: { inspecaoVendaId: inspecao },
        }),
      ).toBe(0);
      expect(
        await database.inspecaoVenda.count({ where: { id: inspecao } }),
      ).toBe(0);
      expect(
        await database.operacaoPosVenda.count({ where: { id: operacao } }),
      ).toBe(0);
      expect(
        await database.chaveVenda.count({
          where: { vendaId: f.id, versao: 6 },
        }),
      ).toBe(0);
      expect((await f.detalhe()).versao).toBe(5);
    }
  });

  it.each([
    'vendas',
    'itens_pos_venda',
    'movimentos_estoque',
    'caixa_movimentos',
    'eventos_auditoria',
    'commit',
  ])('MVP-19 rollback e retry após falha em %s', async (etapa) => {
    const f = await vendida();
    const d = { ...f.devolucao(), itens: [f.apta] };
    const tabela = etapa === 'commit' ? 'chaves_vendas' : etapa;
    const auditorias = await database.eventoAuditoria.count();
    await pool.query(`CREATE FUNCTION falha19() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'falha solicitada' USING ERRCODE='23514'; END $$;
        CREATE ${etapa === 'commit' ? 'CONSTRAINT TRIGGER falha19 AFTER' : 'TRIGGER falha19 BEFORE'}
        ${etapa === 'vendas' ? 'UPDATE' : 'INSERT'} ON ${tabela} ${etapa === 'commit' ? 'DEFERRABLE INITIALLY DEFERRED' : ''}
        FOR EACH ROW EXECUTE FUNCTION falha19()`);
    try {
      expect((await f.enviar('devolucoes', d)).statusCode).toBe(500);
    } finally {
      await pool.query(
        `DROP TRIGGER falha19 ON ${tabela}; DROP FUNCTION falha19()`,
      );
    }
    await f.saldo(6, 0);
    expect(await database.eventoAuditoria.count()).toBe(auditorias);
    expect(await database.operacaoPosVenda.count()).toBe(0);
    expect(await database.inspecaoVenda.count()).toBe(0);
    expect(await database.caixaMovimento.count()).toBe(1);
    expect(
      await database.movimentoEstoque.count({
        where: { inspecaoVendaId: { not: null } },
      }),
    ).toBe(0);
    expect((await f.detalhe()).versao).toBe(4);
    const ok = await f.enviar('devolucoes', d);
    expect(ok.statusCode, ok.body).toBe(201);
    await f.saldo(7, 0);
  });

  it('MVP-19 impede contorno manual, RC-01 e uso de inspeção de outro ciclo, com zero, um ou dois IMEIs', async () => {
    const f = await pronta();
    const produtoId = (
      await post(f.admin.headers, f.base + '/produtos', {
        nome: 'Aparelho',
        precoVenda: '1.00',
        controleEstoque: 'UNIDADES',
        categoriaId: f.categoria.id,
      })
    ).json().id as string;
    const ids: string[] = [];
    for (const imeis of [
      [],
      ['490154203237518'],
      ['356938035643809', '352099001761481'],
      [],
    ]) {
      const u = await post(f.admin.headers, f.base + '/unidades-fisicas', {
        produtoId,
        imeis,
      });
      expect(u.statusCode, u.body).toBe(201);
      ids.push(u.json().id);
    }
    const rc = f.base + '/estoque/reconciliacao/' + produtoId;
    const reconciliar = async () =>
      post(f.admin.headers, rc, {
        base: (await f.get(rc, f.admin.headers)).json().base,
        chaveIdempotencia: randomUUID(),
        justificativa: 'Inventário',
        naoEncontradas: [],
        locais: [
          { localId: f.localId, contagem: 4, unidadesIds: ids, novas: [] },
        ],
      });
    expect((await reconciliar()).statusCode).toBe(201);
    const inc = await f.adicionar(f.id, {
      ...f.item,
      ...controle(3),
      produtoId,
      quantidade: 4,
      unidadesIds: ids,
    });
    const itemVendaId = inc.json().carrinho.itemId;
    const vendidas = ids.slice(0, 3);
    const patch = await requisitar({
      method: 'PATCH',
      headers: f.op.headers,
      url: f.url + '/itens/' + itemVendaId,
      payload: { ...controle(4), quantidade: 3, unidadesIds: vendidas },
    });
    expect(patch.statusCode, patch.body).toBe(200);
    const concluir = await f.concluir({ ...f.cmd, versaoEsperada: 5 });
    expect(concluir.statusCode, concluir.body).toBe(200);
    const pagamentoOriginalId = concluir.json().carrinho.pagamentos[0].id;
    const apta = {
      itemVendaId,
      resultado: 'APTO_REVENDA',
      quantidade: 3,
      unidadesIds: vendidas,
      condicao: 'Testada',
      destinacao: 'Loja',
      localId: f.localId,
    };
    const d = {
      ...controle(6),
      caixaId: f.caixaId,
      justificativa: 'Devolução',
      itens: [apta],
      estornos: [{ pagamentoOriginalId, valor: '3.00' }],
    };
    const devolver = (payload: Record<string, unknown>) =>
      post(f.admin.headers, f.url + '/devolucoes', payload);
    for (const id of [ids[3], randomUUID()]) {
      expect(
        (
          await devolver({
            ...d,
            itens: [{ ...apta, unidadesIds: [ids[0], ids[1], id] }],
          })
        ).statusCode,
      ).toBe(409);
    }
    const manual = (extra: Record<string, unknown> = {}) =>
      post(
        f.admin.headers,
        f.base + '/estoque/movimentos',
        entrada(produtoId, {
          unidadesIds: [ids[0]],
          localId: f.localId,
          ...extra,
        }),
      );
    expect((await manual()).statusCode).toBe(409);
    expect(
      (
        await manual({
          tipo: 'AJUSTE',
          sentido: 'AUMENTO',
          justificativa: 'Correção',
        })
      ).statusCode,
    ).toBe(409);
    expect((await reconciliar()).statusCode).toBe(409);
    await expect(
      withRuntimeContext(f.empresaId, f.filialId, f.admin.user.id, (c) =>
        c.query(
          "UPDATE unidades_fisicas SET classificacao_atual='PROPRIO_LOJA',local_atual_id=$2 WHERE id=$1",
          [ids[0], f.localId],
        ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await pool.query(`CREATE FUNCTION falha_unidade19() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'falha solicitada' USING ERRCODE='23514'; END $$;
      CREATE TRIGGER falha_unidade19 BEFORE UPDATE ON unidades_fisicas FOR EACH ROW EXECUTE FUNCTION falha_unidade19()`);
    try {
      expect((await devolver(d)).statusCode).toBe(500);
    } finally {
      await pool.query(
        'DROP TRIGGER falha_unidade19 ON unidades_fisicas; DROP FUNCTION falha_unidade19()',
      );
    }
    expect(await database.operacaoPosVenda.count()).toBe(0);
    const a = await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
      const reposicao = devolver(d);
      const dono = await esperarBloqueio(pid);
      const outra = manual();
      await esperarBloqueio(dono);
      await confirmar();
      const [retorno, duplicada] = await Promise.all([reposicao, outra]);
      expect(duplicada.statusCode, duplicada.body).toBe(409);
      return retorno;
    });
    expect(a.statusCode, a.body).toBe(201);
    expect(
      await database.unidadeFisica.count({
        where: { produtoId, localAtualId: f.localId },
      }),
    ).toBe(4);
    expect(await database.identificadorImei.count()).toBe(3);
    expect((await devolver({ ...d, ...controle(7) })).statusCode).toBe(409);
    const nova = await f.abrir();
    const inc2 = await f.adicionar(nova, {
      ...f.item,
      ...controle(1),
      produtoId,
      unidadesIds: [ids[0]],
    });
    expect(inc2.statusCode, inc2.body).toBe(201);
    await f.vincular(nova, { ...cliente(), ...controle(2) });
    const url = f.vendas + '/' + nova;
    const r = await post(f.op.headers, url + '/conclusao', {
      ...f.cmd,
      ...controle(3),
    });
    expect(r.statusCode, r.body).toBe(200);
    expect((await manual()).statusCode).toBe(409);
    expect(
      (await manual({ operacaoVinculadaId: a.json().posVenda.inspecoes[0].id }))
        .statusCode,
    ).toBe(409);
    const b = await post(f.admin.headers, url + '/devolucoes', {
      ...d,
      ...controle(4),
      itens: [
        {
          ...apta,
          itemVendaId: inc2.json().carrinho.itemId,
          quantidade: 1,
          unidadesIds: [ids[0]],
        },
      ],
      estornos: [
        {
          pagamentoOriginalId: r.json().carrinho.pagamentos[0].id,
          valor: '1.00',
        },
      ],
    });
    expect(b.statusCode, b.body).toBe(201);
    expect(
      await database.unidadeFisica.count({
        where: { produtoId, localAtualId: f.localId },
      }),
    ).toBe(4);
  }, 30000);

  it.each(['excluído', 'pendência', 'reposição'])(
    'MVP-19 exclusão de produto em disputa com pós-venda — %s',
    async (caso) => {
      const f = await vendida();
      const saida = await post(
        f.admin.headers,
        f.base + '/estoque/movimentos',
        {
          produtoId: f.produtoId,
          localId: f.localId,
          quantidade: 6,
          tipo: 'SAIDA',
          destino: 'Transferido',
          classificacao: 'PROPRIO_LOJA',
          chaveIdempotencia: randomUUID(),
        },
      );
      expect(saida.statusCode, saida.body).toBe(201);
      const excluir = () =>
        requisitar({
          method: 'DELETE',
          headers: f.admin.headers,
          url: f.base + '/produtos/' + f.produtoId,
        });
      const d = f.devolucao();
      if (caso === 'excluído') {
        const excluido = await excluir();
        expect(excluido.statusCode, excluido.body).toBeLessThan(300);
        expect(
          (await f.enviar('devolucoes', { ...d, itens: [f.apta] })).statusCode,
        ).toBe(409);
        expect(await database.estornoVenda.count()).toBe(0);
        const ok = await f.enviar('devolucoes', d);
        expect(ok.statusCode, ok.body).toBe(201);
        const url =
          'devolucoes/' + ok.json().posVenda.operacaoId + '/inspecoes';
        expect(
          (await f.enviar(url, { ...controle(5), itens: [f.apta] })).statusCode,
        ).toBe(409);
        expect(
          (
            await f.enviar(url, {
              ...controle(5),
              itens: [
                {
                  ...f.itemPos,
                  resultado: 'NAO_APTO_REVENDA',
                  condicao: 'Danificado',
                  destinacao: 'Separado',
                },
              ],
            })
          ).statusCode,
        ).toBe(201);
        await f.saldo(0, 0);
      } else {
        await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
          const primeira = f.enviar(
            'devolucoes',
            caso === 'pendência' ? d : { ...d, itens: [f.apta] },
          );
          const dono = await esperarBloqueio(pid);
          const segunda = excluir().then((r) => r);
          await esperarBloqueio(dono);
          await confirmar();
          const [a, b] = await Promise.all([primeira, segunda]);
          expect(a.statusCode, a.body).toBe(201);
          expect(b.statusCode, b.body).toBe(409);
        });
      }
    },
  );

  it('MVP-19 serializa entrada e inativação, rejeita destino já inativo', async () => {
    const f = await vendida();
    const local = async (codigo: string) =>
      (
        await post(f.admin.headers, f.base + '/locais', {
          codigo,
          descricao: 'Depósito ' + codigo,
        })
      ).json().id as string;
    const inativar = (id: string) =>
      requisitar({
        method: 'PATCH',
        url: f.base + '/locais/' + id,
        headers: f.admin.headers,
        payload: { ativo: false },
      });
    const a = await local('A1'),
      b = await local('B1');
    expect((await inativar(a)).statusCode).toBe(200);
    const repor = (localId: string) =>
      f.enviar('devolucoes', {
        ...f.devolucao(),
        itens: [{ ...f.apta, localId }],
      });
    expect((await repor(a)).statusCode).toBe(409);
    await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
      const entrada = repor(b);
      const dono = await esperarBloqueio(pid);
      const outra = inativar(b);
      await esperarBloqueio(dono);
      await confirmar();
      expect((await entrada).statusCode).toBe(201);
      expect((await outra).statusCode).toBe(409);
    });
  });

  it('MVP-19 referências externas e inexistentes têm o mesmo tratamento no SQL e HTTP', async () => {
    const f = await vendida();
    const outra = await carrinho();
    const inexistente = randomUUID();
    const inserir = (
      referencia: string,
      empresa = f.empresaId,
      filial = f.filialId,
    ) =>
      withRuntimeContext(f.empresaId, f.filialId, f.admin.user.id, (c) =>
        c.query(
          `
        INSERT INTO movimentos_estoque (id,empresa_id,filial_id,ator_usuario_id,produto_id,local_id,
          tipo,classificacao,sentido,quantidade,origem,operacao_vinculada_id,chave_idempotencia,hash_conteudo,
          disponivel_anterior,disponivel_posterior)
        VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,'ENTRADA','PROPRIO_LOJA','AUMENTO',1,'Compra',$6,$7,$8,6,7)`,
          [
            empresa,
            filial,
            f.admin.user.id,
            f.produtoId,
            f.localId,
            referencia,
            randomUUID(),
            'c'.repeat(64),
          ],
        ),
      );
    for (const referencia of [outra.id, inexistente]) {
      expect((await inserir(referencia)).rowCount).toBe(1);
      const resposta = await post(
        f.admin.headers,
        f.base + '/estoque/movimentos',
        entrada(f.produtoId, {
          localId: f.localId,
          operacaoVinculadaId: referencia,
        }),
      );
      expect(resposta.statusCode, resposta.body).toBe(201);
      await expect(
        inserir(referencia, outra.empresaId, outra.filialId),
      ).rejects.toMatchObject({
        code: '42501',
        message:
          'new row violates row-level security policy for table "movimentos_estoque"',
      });
    }
    await expect(inserir(f.id)).rejects.toMatchObject({ code: '23514' });
    expect(
      (
        await post(
          f.admin.headers,
          f.base + '/estoque/movimentos',
          entrada(f.produtoId, {
            localId: f.localId,
            operacaoVinculadaId: f.id,
          }),
        )
      ).statusCode,
    ).toBe(409);
  });

  it('MVP-19 textos protegidos no SQL e destinação minimizada na auditoria posterior', async () => {
    const f = await vendida();
    const justificativa = 'Atendimento pessoa@example.test';
    const condicao = 'Íntegra';
    const destinacao = 'Revenda token=privado';
    const devolvida = await f.enviar('devolucoes', {
      ...f.devolucao(),
      justificativa,
    });
    expect(devolvida.statusCode, devolvida.body).toBe(201);
    const origemId = devolvida.json().posVenda.operacaoId as string;
    const inspecao = await f.enviar('devolucoes/' + origemId + '/inspecoes', {
      ...controle(5),
      itens: [{ ...f.apta, condicao, destinacao }],
    });
    expect(inspecao.statusCode, inspecao.body).toBe(201);
    const inspecaoId = inspecao.json().posVenda.inspecoes[0].id as string;
    const eventos = await database.eventoAuditoria.findMany({
      where: {
        acao: { in: ['INSPECIONAR_ITEM_VENDA', 'INSPECIONAR_VENDA'] },
        entidadeId: { in: [f.id, inspecaoId] },
      },
    });
    const destinoMinimo = 'Revenda [SEGREDO OMITIDO]';
    expect(
      eventos.find((e) => e.acao === 'INSPECIONAR_ITEM_VENDA')?.depois,
    ).toMatchObject({ destinacao: destinoMinimo });
    expect(
      eventos.find((e) => e.acao === 'INSPECIONAR_VENDA')?.depois,
    ).toMatchObject({ inspecoes: [{ destinacao: destinoMinimo }] });
    expect(JSON.stringify(eventos)).not.toContain('token=privado');

    const operacional = (sql: string) =>
      withRuntimeContext(
        f.empresaId,
        f.filialId,
        f.op.user.id,
        (c) => c.query(sql),
        'OPERACIONAL',
      );
    for (const sql of [
      'SELECT justificativa FROM operacoes_pos_venda',
      'SELECT condicao FROM inspecoes_venda',
      'SELECT destinacao FROM inspecoes_venda',
    ])
      await expect(operacional(sql)).rejects.toMatchObject({ code: '42501' });
    expect(
      (await operacional('SELECT quantidade,resultado FROM inspecoes_venda'))
        .rows,
    ).toEqual([{ quantidade: 1, resultado: 'APTO_REVENDA' }]);
    const textos = (c: PoolClient) =>
      c.query('SELECT * FROM public.korus_pos_venda_textos($1)', [f.id]);
    expect(
      (
        await withRuntimeContext(
          f.empresaId,
          f.filialId,
          f.op.user.id,
          textos,
          'OPERACIONAL',
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await withRuntimeContext(
          f.empresaId,
          f.filialId,
          f.admin.user.id,
          textos,
        )
      ).rows,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: origemId, justificativa }),
        expect.objectContaining({ id: inspecaoId, condicao, destinacao }),
      ]),
    );
    const admin = await f.get(f.url, f.admin.headers);
    expect(admin.json().posVenda[0]).toMatchObject({
      justificativa: 'Atendimento [EMAIL OMITIDO]',
      atorNome: 'Teste',
      itens: [{ inspecoes: [{ destinacao: destinoMinimo, atorNome: 'Teste', versao: 6, localDescricao: expect.any(String), movimentoId: expect.any(String) }] }],
    });
    const operador = await f.get(f.url, f.op.headers);
    expect(operador.json().posVenda[0]).toMatchObject({
      justificativa: null,
      itens: [
        {
          inspecoes: [
            {
              resultado: 'APTO_REVENDA',
              quantidade: 1,
              condicao: null,
              destinacao: null,
            },
          ],
        },
      ],
    });
  });

  it('MVP-19 protege snapshots, histórico, RLS e replay após rebaixamento de perfil', async () => {
    const f = await vendida();
    const cmd = {
      ...f.devolucao(),
      justificativa: 'CPF 529.982.247-25',
      itens: [f.apta],
    };
    const superAdmin = await session('SUPER_ADMIN', null);
    for (const u of [superAdmin, f.op]) {
      expect((await f.enviar('devolucoes', cmd, u.headers)).statusCode).toBe(
        403,
      );
    }
    const r = await f.enviar('devolucoes', cmd);
    expect(r.statusCode, r.body).toBe(201);
    const historico = await f.get(f.url + '/historico');
    expect(historico.body).toContain('DEVOLVER_VENDA');
    expect(historico.body).not.toMatch(
      /529\.982|precoCusto|hashConteudo|chaveIdempotencia/,
    );
    expect((await f.get(f.url + '/devolucoes')).body).not.toContain('529.982');
    const outras = await loja();
    for (const [empresa, filial, ator] of [
      [outras.empresaId, outras.filialId, outras.admin.user.id],
      [f.empresaId, f.filiais[1].id, f.admin.user.id],
    ]) {
      await withRuntimeContext(empresa, filial, ator, async (c) => {
        for (const tabela of [
          'operacoes_pos_venda',
          'itens_pos_venda',
          'inspecoes_venda',
          'estornos_venda',
        ])
          expect((await c.query('SELECT id FROM ' + tabela)).rowCount).toBe(0);
      });
    }
    const runtimeLocal = (sql: string) =>
      withRuntimeContext(f.empresaId, f.filialId, f.admin.user.id, (c) =>
        c.query(sql),
      );
    for (const sql of [
      "UPDATE vendas SET estado='DEVOLVIDA_INTEGRAL',versao=versao+1",
      'UPDATE vendas SET troco=0',
      "UPDATE vendas SET comercial='{}'",
      'UPDATE vendas SET cliente_id=NULL',
    ]) {
      await expect(runtimeLocal(sql)).rejects.toBeDefined();
    }
    await withRuntimeContext(
      f.empresaId,
      f.filialId,
      f.admin.user.id,
      async (c) => {
        const tabelas =
          await c.query(`SELECT relrowsecurity,relforcerowsecurity,has_table_privilege(oid,'UPDATE,DELETE') AS edita
        FROM pg_class WHERE relname IN ('operacoes_pos_venda','itens_pos_venda','inspecoes_venda','estornos_venda')`);
        expect(tabelas.rowCount).toBe(4);
        for (const t of tabelas.rows)
          expect(t).toEqual({
            relrowsecurity: true,
            relforcerowsecurity: true,
            edita: false,
          });
        await c.query(
          "SELECT set_config('app.current_access','READ_ONLY',true),set_config('app.current_filial_id','',true)",
        );
        expect(
          (await c.query('SELECT id FROM operacoes_pos_venda')).rowCount,
        ).toBe(1);
        expect(
          (await c.query('UPDATE vendas SET versao=versao+1')).rowCount,
        ).toBe(0);
      },
    );
    await database.usuario.update({
      where: { id: f.admin.user.id },
      data: { perfil: 'OPERACIONAL', filialId: f.filialId },
    });
    const atual = await autenticar(f.admin.user);
    expect((await f.enviar('devolucoes', cmd, atual.headers)).statusCode).toBe(
      403,
    );
  }, 15000);

  it('MVP-19 mantém os tetos de quantidade e pagamento na devolução mista e rejeita item removido', async () => {
    const f = await pronta();
    const adicional = await f.adicionar(f.id, { ...f.item, ...controle(3) });
    const removido = adicional.json().carrinho.itemId;
    const remocao = await requisitar({
      method: 'DELETE',
      url: f.url + '/itens/' + removido,
      headers: {
        ...f.op.headers,
        'idempotency-key': randomUUID(),
        'x-versao-esperada': '4',
      },
    });
    expect(remocao.statusCode, remocao.body).toBe(200);
    const r = await f.concluir({
      ...controle(5),
      pagamentos: [
        { meio: 'DINHEIRO', valorRecebido: '30.00' },
        { meio: 'PIX', valor: '12.00', confirmadoManualmente: true },
      ],
    });
    expect(r.statusCode, r.body).toBe(200);
    const [dinheiro, pix] = r.json().carrinho.pagamentos;
    const devolver = (payload: Record<string, unknown>) =>
      post(f.admin.headers, f.url + '/devolucoes', payload);
    const item = {
      itemVendaId: f.itemId,
      quantidade: 1,
      resultado: 'PENDENTE_INSPECAO',
    };
    const d = {
      ...controle(6),
      justificativa: 'Devolução',
      caixaId: f.caixaId,
      itens: [item],
      estornos: [
        { pagamentoOriginalId: dinheiro.id, valor: '0.35' },
        {
          pagamentoOriginalId: pix.id,
          valor: '12.00',
          confirmadoManualmente: true,
        },
      ],
    };
    expect(
      (await devolver({ ...d, itens: [{ ...item, itemVendaId: removido }] }))
        .statusCode,
    ).toBe(409);
    expect(
      (await devolver({ ...d, itens: [{ ...item, quantidade: 3 }] }))
        .statusCode,
    ).toBe(409);
    const ok = await devolver(d);
    expect(ok.statusCode, ok.body).toBe(201);
    expect(
      (await devolver({ ...d, estornos: [...d.estornos].reverse() })).json()
        .repetida,
    ).toBe(true);
    expect((await devolver({ ...d, ...controle(7) })).statusCode).toBe(409);
    const fim = {
      ...d,
      ...controle(7),
      estornos: [{ pagamentoOriginalId: dinheiro.id, valor: '12.35' }],
    };
    expect(
      (await devolver({ ...fim, itens: [{ ...item, quantidade: 2 }] }))
        .statusCode,
    ).toBe(409);
    expect((await devolver(fim)).statusCode).toBe(201);
    expect(await database.estornoVenda.count()).toBe(3);
    expect((await f.detalhe()).pagamentos).toMatchObject([
      { remanescente: '0.00' },
      { remanescente: '0.00' },
    ]);
  });

  it('MVP-19 fraciona a inspeção após o prazo, sem estornar de novo nem alterar o reservado', async () => {
    const f = await pronta();
    await prazoCurto(f.id);
    const r = await f.concluir();
    expect(r.statusCode, r.body).toBe(200);
    const id = await f.abrir();
    expect(
      (await f.adicionar(id, { ...f.item, ...controle(1) })).statusCode,
    ).toBe(201);
    await esperarPrazo(f.id);
    const item = {
      itemVendaId: f.itemId,
      quantidade: 2,
      resultado: 'PENDENTE_INSPECAO',
    };
    const cancelamento = {
      ...controle(4),
      caixaId: f.caixaId,
      justificativa: 'Correção',
      destinacoes: [item],
      estornos: [
        {
          pagamentoOriginalId: r.json().carrinho.pagamentos[0].id,
          valor: '24.70',
        },
      ],
    };
    const url = f.url + '/cancelamento';
    const retorno = await post(f.admin.headers, url, cancelamento);
    expect(retorno.statusCode, retorno.body).toBe(200);
    await f.saldo(5, 1);
    expect((await f.fechar()).statusCode).toBe(201);
    const resolver = (v: number, linha: object) =>
      post(f.admin.headers, url + '/inspecoes', {
        ...controle(v),
        itens: [linha],
      });
    const primeira = await resolver(5, {
      ...item,
      quantidade: 1,
      resultado: 'APTO_REVENDA',
      localId: f.localId,
      condicao: 'Boa',
      destinacao: 'Revenda',
    });
    expect(primeira.statusCode, primeira.body).toBe(201);
    await f.saldo(6, 1);
    const inapta = {
      ...item,
      resultado: 'NAO_APTO_REVENDA',
      condicao: 'Dano',
      destinacao: 'Separada',
    };
    expect((await resolver(6, inapta)).statusCode).toBe(409);
    expect((await resolver(6, { ...inapta, quantidade: 1 })).statusCode).toBe(
      201,
    );
    expect((await f.detalhe()).posVenda[0].itens[0]).toMatchObject({
      pendente: 0,
      quantidade: 2,
    });
    expect(await database.estornoVenda.count()).toBe(1);
    await f.saldo(6, 1);
  }, 15000);

  async function esperarBloqueio(pid: number, ignorarPid = 0) {
    const sinal = sinalCaso;
    const fim = Date.now() + 3000;
    do {
      sinal.throwIfAborted();
      const r = await pool.query<{ pid: number }>(
        'SELECT pid FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid)) AND pid <> $2',
        [pid, ignorarPid],
      );
      if (r.rows.length) return r.rows[0].pid;
      await esperar(15, undefined, { signal: sinal });
    } while (Date.now() < fim);
    throw new Error('Espera de lock não observada no PostgreSQL');
  }
  async function barreira<T>(
    consulta: string,
    id: string,
    disputar: (pid: number, confirmar: () => Promise<void>) => Promise<T>,
    sinal = sinalCaso,
  ) {
    sinal?.throwIfAborted();
    const conexao = await pool.connect();
    let encerramento: Promise<void> | undefined;
    const encerrar = (comando: 'COMMIT' | 'ROLLBACK') => {
      encerramento ??= conexao.query(comando).then(() => undefined);
      return encerramento;
    };
    const cancelar = () => {
      // Libera os locks mesmo quando o callback ainda aguarda uma resposta HTTP.
      void encerrar('ROLLBACK').catch(() => undefined);
    };
    try {
      sinal?.throwIfAborted();
      await conexao.query('BEGIN');
      sinal?.throwIfAborted();
      const pid = (await conexao.query('SELECT pg_backend_pid() pid')).rows[0]
        .pid as number;
      sinal?.throwIfAborted();
      await conexao.query(consulta, [id]);
      sinal?.addEventListener('abort', cancelar, { once: true });
      sinal?.throwIfAborted();
      const resultado = await disputar(pid, () =>
        encerrar(sinal?.aborted ? 'ROLLBACK' : 'COMMIT'),
      );
      sinal?.throwIfAborted();
      return resultado;
    } finally {
      sinal?.removeEventListener('abort', cancelar);
      await encerrar('ROLLBACK').then(
        () => conexao.release(),
        (erro: unknown) => {
          conexao.release(true);
          throw erro;
        },
      );
    }
  }
  const travarCaixa = 'SELECT id FROM caixas WHERE id=$1 FOR UPDATE';

  it('limpeza de Vendas libera a barreira de um caso cancelado e aguarda o HTTP', async () => {
    const f = await pronta();
    const cancelamento = new AbortController();
    let confirmarBloqueio!: () => void;
    const bloqueioObservado = new Promise<void>((resolve) => {
      confirmarBloqueio = resolve;
    });
    let liberarParaTeste: (() => Promise<unknown>) | undefined;
    let respondeu = false;
    let terminou = false;
    let limite: ReturnType<typeof setTimeout> | undefined;

    const encerramento = barreira(
      travarCaixa,
      f.caixaId,
      async (pid, confirmar) => {
        liberarParaTeste = confirmar;
        const resposta = operacoes.acompanhar(f.concluir().then(() => {
          respondeu = true;
        }));
        await esperarBloqueio(pid);
        confirmarBloqueio();
        return resposta;
      },
      cancelamento.signal,
    )
      .catch((erro: unknown) => erro)
      .finally(() => { terminou = true; });

    try {
      await Promise.race([
        bloqueioObservado,
        encerramento.then((erro) => {
          throw erro ?? new Error('A requisição terminou antes de aguardar o lock.');
        }),
      ]);
      const motivo = new Error('Cancelamento controlado do caso de Vendas');
      cancelamento.abort(motivo);
      const resultado = await Promise.race([
        encerramento,
        new Promise<never>((_, reject) => {
          limite = setTimeout(
            () => reject(new Error('O cancelamento deixou a barreira aberta.')),
            1_500,
          );
        }),
      ]);
      expect(resultado).toBe(motivo);
      expect(respondeu).toBe(true);
    } finally {
      clearTimeout(limite);
      if (!terminou) await liberarParaTeste?.();
      await encerramento;
    }
  });

  it.each(['venda', 'fechamento'] as const)(
    'MVP-22 serializa conclusão, consumo de peça e fechamento com %s primeiro',
    async (primeiro) => {
      const f = await carrinho(1);
      const os = await autorizarOs(f, '10.05');
      const atribuir = await post(f.admin.headers, os.url + '/tecnico', {
        usuarioId: f.op.user.id,
      });
      expect(atribuir.statusCode, atribuir.body).toBe(201);
      const executar = await post(f.op.headers, os.url + '/execucao/iniciar', {});
      expect(executar.statusCode, executar.body).toBe(201);
      const reserva = await f.adicionar();
      expect(reserva.statusCode, reserva.body).toBe(201);
      await f.saldo(0, 1);

      const caixa = f.base + '/caixas/' + f.caixaId;
      const vendaPrimeiro = primeiro === 'venda';
      const esperado = vendaPrimeiro ? '12.35' : '0.00';
      const cmdVenda = {
        ...controle(2),
        pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '20.00' }],
      };
      const concluir = () => post(f.op.headers, f.url + '/conclusao', cmdVenda);
      const fechar = () => post(f.admin.headers, caixa + '/fechamento', {
        chaveIdempotencia: randomUUID(),
        contagens: contagens(esperado),
      });
      const consumir = () => post(f.op.headers, os.url + '/pecas', {
        chaveIdempotencia: randomUUID(),
        numeroVersao: 1,
        produtoId: f.produtoId,
        localId: f.localId,
        quantidade: 1,
      });
      const receberOs = () => post(f.op.headers, os.url + '/pagamentos', {
        chaveIdempotencia: randomUUID(),
        caixaId: f.caixaId,
        numeroVersao: 1,
        meio: 'DINHEIRO',
        valor: '1.00',
      });
      const requisicoes: ReturnType<typeof post>[] = [];
      const acompanhar = (requisicao: ReturnType<typeof post>) => {
        requisicoes.push(requisicao);
        return requisicao;
      };

      const [venda, fechamento, consumo, pagamentoOs] = await barreira(
        travarCaixa,
        f.caixaId,
        async (pid, confirmar) => {
          const primeira = acompanhar(vendaPrimeiro ? concluir() : fechar());
          const primeiroPid = await esperarBloqueio(pid);
          const segunda = acompanhar(vendaPrimeiro ? fechar() : concluir());
          const segundoPid = await esperarBloqueio(primeiroPid);
          const vendaPid = vendaPrimeiro ? primeiroPid : segundoPid;
          const terceira = acompanhar(consumir());
          const consumoPid = await esperarBloqueio(vendaPid, vendaPrimeiro ? segundoPid : 0);
          const quarta = acompanhar(receberOs());
          await esperarBloqueio(consumoPid);
          await confirmar();
          return Promise.all([
            vendaPrimeiro ? primeira : segunda,
            vendaPrimeiro ? segunda : primeira,
            terceira,
            quarta,
          ]);
        },
      ).finally(() => Promise.allSettled(requisicoes));

      expect(venda.statusCode, venda.body).toBe(vendaPrimeiro ? 200 : 409);
      expect(fechamento.statusCode, fechamento.body).toBe(201);
      expect(consumo.statusCode, consumo.body).toBe(409);
      expect(pagamentoOs.statusCode, pagamentoOs.body).toBe(409);
      expect(fechamento.json().fechamento.contagens.DINHEIRO).toEqual({
        esperado, contado: esperado, diferenca: '0.00',
      });
      await f.saldo(0, vendaPrimeiro ? 0 : 1);
      const pecas = await f.get(os.url + '/pecas');
      expect(pecas.statusCode, pecas.body).toBe(200);
      expect(pecas.json()).toMatchObject({ itens: [], total: 0 });
      expect(await database.movimentoEstoque.count({ where: { vendaId: f.id } }))
        .toBe(vendaPrimeiro ? 1 : 0);

      const repetirVenda = await concluir();
      expect(repetirVenda.statusCode, repetirVenda.body).toBe(vendaPrimeiro ? 200 : 409);
      if (vendaPrimeiro) {
        expect(repetirVenda.json()).toEqual({ ...venda.json(), repetida: true });
      } else {
        const cancelar = await f.cancelar();
        expect(cancelar.statusCode, cancelar.body).toBe(200);
        await f.saldo(1, 0);
        const uso = await consumir();
        expect(uso.statusCode, uso.body).toBe(201);
        await f.saldo(0, 0);
      }
      const financeiroOs = await f.get(os.url + '/pagamentos');
      expect(financeiroOs.statusCode, financeiroOs.body).toBe(200);
      expect(financeiroOs.json()).toMatchObject({ pagamentos: [], totalPago: '0.00' });
      const detalhe = await f.get(caixa, f.admin.headers);
      expect(detalhe.statusCode, detalhe.body).toBe(200);
      const extrato = detalhe.json();
      expect(extrato.estado).toBe('FECHADO');
      expect(extrato.movimentos).toEqual(vendaPrimeiro ? [
        expect.objectContaining({
          tipo: 'PAGAMENTO_VENDA', vendaId: f.id, ordemServicoId: null, valor: '12.35',
        }),
      ] : []);
      if (vendaPrimeiro) {
        expect(Date.parse(extrato.movimentos[0].ocorridoEm))
          .toBeLessThanOrEqual(Date.parse(extrato.fechadoEm));
      }
    },
    15000,
  );

  it.each(['replay', 'nova chave', 'cancelamento', 'política', 'fechamento'])(
    'MVP-18 conclusão detém a venda contra %s',
    async (caso) => {
      const f = await pronta();
      await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
        const primeira = f.concluir();
        const dono = await esperarBloqueio(pid);
        const outra =
          caso === 'replay'
            ? f.concluir()
            : caso === 'nova chave'
              ? f.concluir({ ...f.cmd, ...controle(3) })
              : caso === 'cancelamento'
                ? f.cancelarVenda(3)
                : caso === 'política'
                  ? f.politica(f.limites())
                  : f.fechar();
        await esperarBloqueio(dono);
        await confirmar();
        const [a, b] = await Promise.all([primeira, outra]);
        expect(a.statusCode, a.body).toBe(200);
        expect(b.statusCode, b.body).toBe(
          caso === 'fechamento'
            ? 201
            : caso === 'replay' || caso === 'política'
              ? 200
              : 409,
        );
        if (caso === 'replay')
          expect(b.json()).toEqual({ ...a.json(), repetida: true });
        if (caso === 'política')
          expect((await f.detalhe()).comercial.politica.versao).toBe(0);
        if (caso === 'fechamento')
          expect(
            (
              await database.caixaFechamentoContagem.findFirstOrThrow({
                where: { meio: 'DINHEIRO' },
              })
            ).diferenca.isZero(),
          ).toBe(true);
      });
      await f.saldo(6, 0);
      expect(await database.pagamentoVenda.count()).toBe(1);
      expect(
        await database.movimentoEstoque.count({ where: { vendaId: f.id } }),
      ).toBe(1);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'CONCLUIR_VENDA' },
        }),
      ).toBe(1);
    },
  );

  it.each(['fechamento', 'cancelamento', 'política', 'expiração'])(
    'MVP-18 %s obtém o lock antes da conclusão',
    async (caso) => {
      const f = await pronta();
      const job = processador();
      if (caso === 'expiração') await f.vencer();
      const [sql, id] =
        caso === 'fechamento'
          ? [travarCaixa, f.caixaId]
          : caso === 'política'
            ? [
                "SELECT pg_advisory_xact_lock_shared(hashtext($1),hashtext('politica-comercial'))",
                f.empresaId,
              ]
            : ['SELECT id FROM produtos WHERE id=$1 FOR UPDATE', f.produtoId];
      try {
        await barreira(sql, id, async (pid, confirmar) => {
          const primeira =
            caso === 'fechamento'
              ? f.fechar()
              : caso === 'cancelamento'
                ? f.cancelarVenda(3)
                : caso === 'política'
                  ? f.politica(f.limites())
                  : job.executar();
          const dono = await esperarBloqueio(pid);
          const concluir = f.concluir();
          await esperarBloqueio(dono);
          await confirmar();
          const a = await primeira;
          expect(typeof a === 'number' ? a : a.statusCode).toBe(
            caso === 'expiração' ? 1 : caso === 'fechamento' ? 201 : 200,
          );
          const r = await concluir;
          expect(r.statusCode, r.body).toBe(caso === 'política' ? 200 : 409);
          if (caso === 'política')
            expect(r.json().carrinho.comercial.politica.versao).toBe(1);
        });
      } finally {
        await job.onModuleDestroy();
      }
      expect(await database.pagamentoVenda.count()).toBe(
        caso === 'política' ? 1 : 0,
      );
      if (caso === 'fechamento') await f.saldo(6, 2);
      else if (caso !== 'política') await f.saldo(8, 0);
    },
  );

  async function prazoCurto(id: string) {
    await pool.query(
      "UPDATE vendas SET expira_em=date_trunc('milliseconds',clock_timestamp())+interval '1.5 seconds' WHERE id=$1",
      [id],
    );
    await pool.query(
      'UPDATE reservas_venda SET expira_em=v.expira_em FROM vendas v WHERE v.id=venda_id AND v.id=$1',
      [id],
    );
  }
  async function esperarPrazo(id: string) {
    await pool.query(
      'SELECT pg_sleep(greatest(0,extract(epoch from expira_em-clock_timestamp()))+0.05) FROM vendas WHERE id=$1',
      [id],
    );
  }

  it('MVP-18 expira durante espera do caixa, SKIP LOCKED e retomada após rollback', async () => {
    const f = await pronta();
    const job = processador();
    try {
      await prazoCurto(f.id);
      await barreira(travarCaixa, f.caixaId, async (pid, confirmar) => {
        const r = f.concluir();
        await esperarBloqueio(pid);
        await esperarPrazo(f.id);
        expect(await job.executar()).toBe(0);
        await confirmar();
        expect((await r).statusCode).toBe(409);
      });
      await f.saldo(6, 2);
      expect(await database.pagamentoVenda.count()).toBe(0);
      expect(await job.executar()).toBe(1);
      await f.saldo(8, 0);
    } finally {
      await job.onModuleDestroy();
    }
  });

  it('MVP-18 replay após prazo e fechamento revalida ator, chave e sessão', async () => {
    const f = await pronta();
    await prazoCurto(f.id);
    const primeira = await f.concluir();
    expect(primeira.statusCode, primeira.body).toBe(200);
    expect((await f.fechar()).statusCode).toBe(201);
    await esperarPrazo(f.id);
    expect((await f.concluir()).json()).toEqual({
      ...primeira.json(),
      repetida: true,
    });
    expect((await f.concluir(f.cmd, f.admin.headers)).statusCode).toBe(409);
    expect((await f.concluir({ ...f.cmd, pagamentos: [] })).statusCode).toBe(
      409,
    );
    await database.sessao.updateMany({
      where: { usuarioId: f.op.user.id },
      data: { revokedAt: new Date() },
    });
    expect((await f.concluir()).statusCode).toBe(401);
  });

  it.each(['estoque', 'caixa', 'auditoria', 'commit'])(
    'MVP-18 rollback de todos os efeitos por falha em %s',
    async (etapa) => {
      const f = await pronta();
      const tabela =
        etapa === 'estoque'
          ? 'movimentos_estoque'
          : etapa === 'caixa'
            ? 'caixa_movimentos'
            : 'eventos_auditoria';
      const momento =
        etapa === 'commit'
          ? 'CONSTRAINT TRIGGER falha18 AFTER'
          : 'TRIGGER falha18 BEFORE';
      await pool.query(`CREATE FUNCTION falha18() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'falha solicitada' USING ERRCODE='23514'; END $$;
      CREATE ${momento} INSERT ON ${tabela} ${etapa === 'commit' ? 'DEFERRABLE INITIALLY DEFERRED' : ''} FOR EACH ROW EXECUTE FUNCTION falha18()`);
      try {
        const r = await f.concluir();
        expect(r.statusCode, r.body).toBe(500);
      } finally {
        await pool.query(
          `DROP TRIGGER falha18 ON ${tabela}; DROP FUNCTION falha18()`,
        );
      }
      await f.saldo(6, 2);
      expect((await f.detalhe()).estado).toBe('EM_ANDAMENTO');
      expect(
        await database.reservaVenda.count({ where: { estado: 'ATIVA' } }),
      ).toBe(1);
      expect(await database.pagamentoVenda.count()).toBe(0);
      expect(await database.caixaMovimento.count()).toBe(0);
      expect(
        await database.chaveCaixa.count({ where: { tipo: 'PAGAMENTO_VENDA' } }),
      ).toBe(0);
      expect(
        await database.movimentoEstoque.count({ where: { vendaId: f.id } }),
      ).toBe(0);
      expect(
        await database.chaveVenda.count({ where: { acao: 'CONCLUIR_VENDA' } }),
      ).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'CONCLUIR_VENDA' },
        }),
      ).toBe(0);
      expect((await f.concluir()).statusCode).toBe(200);
    },
  );

  it('MVP-18 recusa consumo isolado no commit e vínculo financeiro cruzado na mesma filial', async () => {
    const f = await pronta();
    const direto = (fn: (c: PoolClient) => Promise<unknown>) =>
      withRuntimeContext(
        f.empresaId,
        f.filialId,
        f.op.user.id,
        fn,
        'OPERACIONAL',
      );
    await expect(
      direto((c) =>
        c.query(
          "UPDATE reservas_venda SET estado='CONSUMIDA',resolvida_em=clock_timestamp() WHERE venda_id=$1",
          [f.id],
        ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await f.saldo(6, 2);
    const segunda = await f.abrir();
    expect((await f.concluir()).statusCode).toBe(200);
    const pagamento = await database.pagamentoVenda.findFirstOrThrow();
    await expect(
      direto((c) =>
        c.query(
          `INSERT INTO pagamentos_venda
      (id,venda_id,empresa_id,filial_id,caixa_id,ordem,meio,recebido,liquido,confirmado_manualmente,movimento_id)
      VALUES(gen_random_uuid(),$1,$2,$3,$4,1,'DINHEIRO',30,24.70,false,$5)`,
          [segunda, f.empresaId, f.filialId, f.caixaId, pagamento.movimentoId],
        ),
      ),
    ).rejects.toMatchObject({ code: '23505' });
    // Testa a FK composta independentemente do índice único que também protege a operação.
    await expect(
      pool.query('UPDATE pagamentos_venda SET venda_id=$1 WHERE id=$2', [
        segunda,
        pagamento.id,
      ]),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'pagamento_movimento_fk',
    });
    for (const tabela of [
      'pagamentos_venda',
      'caixa_movimentos',
      'movimentos_estoque',
      'chaves_vendas',
      'custos_itens_venda',
    ]) {
      await expect(
        direto((c) => c.query('DELETE FROM ' + tabela)),
      ).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      direto((c) => c.query('UPDATE pagamentos_venda SET liquido=0')),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it.each([true, false])('conclui com CNPJ vinculado ou após remover a identificação (remover: %s)', async (remover) => {
    const f = await comercial();
    const vinculo = await f.vincular(f.id, { ...controle(2), documento: '12.abc.345/01de-35' });
    expect(vinculo.statusCode, vinculo.body).toBe(200);
    const clienteId = vinculo.json().venda.clienteId;
    const busca = await post(f.op.headers, f.vendas + '/clientes/busca', { documento: '12ABC34501DE35' });
    expect(busca.statusCode, busca.body).toBe(200);
    expect(busca.json().cliente).toEqual({ id: clienteId, cnpj: '12.ABC.345/01DE-35', nome: null, telefone: null });

    if (remover) {
      const desvinculo = { ...controle(3), documento: null };
      const enviado = await f.vincular(f.id, desvinculo);
      expect(enviado.statusCode, enviado.body).toBe(200);
      const replay = await f.vincular(f.id, desvinculo);
      expect(replay.json()).toMatchObject({ repetida: true, venda: { clienteId: null, versao: 4 } });
    }

    const cmd = {
      ...controle(remover ? 4 : 3),
      pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '30.00' }],
    };
    const concluir = () => post(f.op.headers, f.url + '/conclusao', cmd);
    const resposta = await concluir();
    expect(resposta.statusCode, resposta.body).toBe(200);
    expect(resposta.json().venda).toMatchObject({ estado: 'CONCLUIDA', clienteId: remover ? null : clienteId });
    expect((await concluir()).json()).toMatchObject({ repetida: true });

    const cancelamento = {
      ...controle(resposta.json().venda.versao),
      caixaId: f.caixaId,
      justificativa: 'Retorno do item',
      destinacoes: [
        { itemVendaId: f.itemId, quantidade: 2, resultado: 'PENDENTE_INSPECAO' },
      ],
      estornos: [{ pagamentoOriginalId: resposta.json().carrinho.pagamentos[0].id, valor: '24.70' }],
    };
    const cancelar = () => post(f.admin.headers, f.url + '/cancelamento', cancelamento);
    const cancelada = await cancelar();
    expect(cancelada.statusCode, cancelada.body).toBe(200);
    expect(cancelada.json().venda).toMatchObject({ estado: 'CANCELADA', clienteId: remover ? null : clienteId });
    expect((await cancelar()).json()).toEqual({ ...cancelada.json(), repetida: true });
  });

  it('MVP-18 valida entrada, escopo, proprietário, versão, caixa e divergência de saldo', async () => {
    const f = await comercial();
    const cmd = {
      ...controle(2),
      pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '30.00' }],
    };
    const url = f.url + '/conclusao';
    const enviar = (body: Record<string, unknown>) =>
      post(f.op.headers, url, body);
    await f.vincular(f.id, { ...cliente(), ...controle(2) });
    expect((await enviar(cmd)).statusCode).toBe(409);
    cmd.versaoEsperada = 3;
    for (const body of [
      { ...cmd, troco: '5.30' },
      { ...cmd, pagamentos: [{ meio: 'PIX', valor: '24.70', cvv: '1' }] },
      {
        ...cmd,
        pagamentos: [{ meio: 'DINHEIRO', valorRecebido: '1000000000.00' }],
      },
    ]) {
      expect((await enviar(body)).statusCode).toBe(400);
    }
    expect((await enviar({ ...cmd, pagamentos: [] })).statusCode).toBe(409);
    for (const sessao of [
      await session('OPERACIONAL', f.empresaId, f.filialId),
      await session('SUPER_ADMIN', null),
      (await loja()).admin,
    ]) {
      expect((await post(sessao.headers, url, cmd)).statusCode).toBe(403);
    }
    expect(
      (
        await post(
          f.admin.headers,
          url.replace(f.filialId, f.filiais[1].id),
          cmd,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await post(
          f.admin.headers,
          url.replace('/filiais/' + f.filialId, ''),
          cmd,
        )
      ).statusCode,
    ).toBe(404);
    await pool.query(
      'UPDATE saldos_locais SET quantidade=1 WHERE produto_id=$1',
      [f.produtoId],
    );
    expect((await enviar(cmd)).statusCode).toBe(409);
    expect(await database.pagamentoVenda.count()).toBe(0);
  });

  it('MVP-18 mantém 50 entradas máximas sem criar movimentos de valor zero', async () => {
    const f = await pronta();
    const r = await f.concluir({
      ...f.cmd,
      pagamentos: Array.from({ length: 50 }, () => ({
        meio: 'DINHEIRO',
        valorRecebido: '999999999.99',
      })),
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().carrinho).toMatchObject({
      dinheiroRecebido: '49999999999.50',
      troco: '49999999974.80',
    });
    expect(await database.pagamentoVenda.count()).toBe(50);
    expect(await database.caixaMovimento.count()).toBe(1);
  });

  it.each([true, false])(
    'MVP-18 administrador conclui pelo vendedor apenas com aprovação vigente (%s)',
    async (vigente) => {
      const f = await comercial();
      const id = await f.pendente();
      await f.decidir(id);
      await f.vincular(f.id, { ...cliente(), ...controle(5) });
      if (!vigente) await f.politica(f.limites());
      const cmd = {
        ...controle(6),
        pagamentos: [
          { meio: 'PIX', valor: '22.23', confirmadoManualmente: true },
        ],
      };
      const r = await post(f.admin.headers, f.url + '/conclusao', cmd);
      expect(r.statusCode, r.body).toBe(vigente ? 200 : 409);
      if (vigente) {
        expect(r.json()).toMatchObject({
          venda: { vendedorId: f.op.user.id },
          carrinho: {
            comercial: { aprovacaoId: id },
            concluidaPor: f.admin.user.id,
          },
        });
        expect(
          (await database.caixaMovimento.findFirstOrThrow()).atorUsuarioId,
        ).toBe(f.admin.user.id);
      } else {
        await f.saldo(6, 2);
        expect(await database.caixaMovimento.count()).toBe(0);
      }
    },
  );

  it('MVP-18 confirma 50 pagamentos eletrônicos separados sem arredondar o agregado', async () => {
    const f = await pronta();
    const pagamentos = Array.from({ length: 50 }, (_, i) => ({
      meio: 'PIX',
      valor: i === 49 ? '0.69' : '0.49',
      confirmadoManualmente: true,
    }));
    const r = await f.concluir({ ...f.cmd, pagamentos });
    expect(r.statusCode, r.body).toBe(200);
    const movimentos = await database.caixaMovimento.findMany({
      where: { vendaId: f.id },
    });
    expect(movimentos).toHaveLength(50);
    expect(new Set(movimentos.map((m) => m.chaveIdempotencia)).size).toBe(50);
    expect(await database.pagamentoVenda.count()).toBe(50);
    expect((await f.concluir({ ...f.cmd, pagamentos })).json()).toEqual({
      ...r.json(),
      repetida: true,
    });
  });

  it('MVP-17 exige decisão explícita, revalida a foto, preserva cliente, replay e histórico', async () => {
    const f = await comercial();
    const prazo = (await f.detalhe()).expiraEm;
    const id = await f.pendente();
    const fila = await f.fila();
    expect(fila.statusCode, fila.body).toBe(200);
    expect(fila.headers['cache-control']).toBe('no-store');
    expect(fila.json()).toMatchObject({
      total: 1,
      itens: [
        {
          id,
          vendaId: f.id,
          versaoAtual: 4,
          solicitanteId: f.op.user.id,
          justificativa: 'Cotação exclusiva',
          fotografia: {
            subtotal: '24.70',
            valorMonetario: '2.47',
            totalLiquido: '22.23',
            politica: { versao: 0 },
          },
        },
      ],
    });
    expect(fila.body).not.toMatch(/cpf|telefone|precoCusto|hash|chave|imei/i);
    await expect(f.validar()).rejects.toThrow();
    expect((await f.editar(4, 1)).statusCode).toBe(409);
    expect(
      (await f.adicionar(f.id, { ...f.item, ...controle(4) })).statusCode,
    ).toBe(409);
    expect(
      (
        await requisitar({
          method: 'DELETE',
          url: f.url + '/itens/' + f.itemId,
          headers: {
            ...f.op.headers,
            'idempotency-key': randomUUID(),
            'x-versao-esperada': '4',
          },
        })
      ).statusCode,
    ).toBe(409);
    const cmd = controle(4);
    const aprovar = () => f.decidir(id, 'APROVAR', 4, f.admin.headers, cmd);
    const a = await aprovar();
    expect(a.statusCode, a.body).toBe(200);
    expect(await f.validar()).toMatchObject({
      aprovacaoId: id,
      versaoComercial: 2,
      totalLiquido: '22.23',
    });
    expect(
      (await f.vincular(f.id, { ...cliente(), versaoEsperada: 5 })).statusCode,
    ).toBe(200);
    expect(await f.validar()).toMatchObject({ aprovacaoId: id });
    expect((await f.editar(6, 1)).statusCode).toBe(200);
    expect((await f.editar(7, 2)).statusCode).toBe(200);
    await expect(f.validar()).rejects.toThrow();
    expect(await f.detalhe()).toMatchObject({
      expiraEm: prazo,
      comercial: {
        elegivelComercialmente: false,
        versaoComercial: 4,
        estadoAprovacao: 'INVALIDADA',
      },
    });
    expect((await aprovar()).json()).toEqual({ ...a.json(), repetida: true });
    expect(
      await database.aprovacaoComercialVenda.findUnique({ where: { id } }),
    ).toMatchObject({
      estado: 'INVALIDADA',
      decisao: 'APROVAR',
      decisorId: f.admin.user.id,
    });
    const eventos = await database.eventoAuditoria.findMany({
      where: { entidadeId: f.id },
    });
    expect(eventos.filter((e) => e.acao === 'APROVAR_AJUSTE')).toHaveLength(1);
    expect(eventos.map((e) => e.acao)).toEqual(
      expect.arrayContaining(['SOLICITAR_APROVACAO', 'INVALIDAR_APROVACAO']),
    );
    expect(JSON.stringify(eventos)).not.toMatch(
      /Cotação exclusiva|Análise interna/,
    );
    expect(
      (await f.get(f.url + '/historico')).json().itens[4].comercial.aprovacaoId,
    ).toBe(id);
  });

  it('MVP-17 revalida sessão inclusive em replay e impede escrita consolidada', async () => {
    const f = await comercial();
    const cmd = f.ajuste();
    expect((await f.ajustar(cmd)).statusCode).toBe(200);
    await database.sessao.updateMany({
      where: { usuarioId: f.op.user.id },
      data: { revokedAt: new Date() },
    });
    expect((await f.ajustar(cmd)).statusCode).toBe(401);
    expect(
      (
        await requisitar({
          method: 'PUT',
          url: '/empresas/' + f.empresaId + '/vendas/politica',
          headers: f.admin.headers,
          payload: f.limites(),
        })
      ).statusCode,
    ).toBe(404);
    expect(await database.politicaComercialVenda.count()).toBe(0);
  });

  it('MVP-17 aplica acréscimo fixo no teto e exige aprovação um centavo acima do limite', async () => {
    const f = await comercial();
    expect((await f.politica(f.limites('EMPRESA', 0, '10'))).statusCode).toBe(
      200,
    );
    const fixo = (versao: number, valor: string) =>
      f.ajustar({
        ...controle(versao),
        tipo: 'ACRESCIMO',
        modalidade: 'FIXO',
        valor,
      });
    expect((await fixo(2, '24.71')).statusCode).toBe(409);
    expect((await fixo(2, '2.47')).json().carrinho).toMatchObject({
      elegivelComercialmente: true,
      totalLiquido: '27.17',
    });
    expect((await fixo(3, '2.48')).json().carrinho).toMatchObject({
      elegivelComercialmente: false,
      totalLiquido: '27.18',
    });
    expect((await f.solicitar(4)).statusCode).toBe(201);
    expect((await f.cancelarVenda(5)).statusCode).toBe(200);
    expect((await f.fila('?estado=INVALIDADA')).json().total).toBe(1);
  });

  it('MVP-17 PATCH sem alteração material mantém a aprovação e a versão comercial', async () => {
    const f = await comercial();
    const id = await f.pendente();
    expect((await f.decidir(id)).statusCode).toBe(200);
    expect((await f.editar(5, 2)).statusCode).toBe(200);
    expect(await f.validar()).toMatchObject({
      versaoComercial: 2,
      aprovacaoId: id,
    });
  });

  it('MVP-17 política herdada obsoleta sai da fila antes da paginação e permite nova solicitação', async () => {
    const f = await comercial();
    const id = await f.pendente();
    const p = f.limites();
    expect((await f.politica(p)).statusCode).toBe(200);
    expect((await f.politica(p)).json().repetida).toBe(true);
    expect((await f.politica(f.limites())).statusCode).toBe(409);
    expect(
      (await f.politica({ ...p, prazoReservaMinutos: 10 })).statusCode,
    ).toBe(400);
    expect(
      (
        await f.politica({
          ...controle(0),
          escopo: 'EMPRESA',
          prazoReservaMinutos: 10,
          chaveIdempotencia: p.chaveIdempotencia,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await f.ajustar({
          ...f.ajuste(4),
          chaveIdempotencia: p.chaveIdempotencia,
        })
      ).statusCode,
    ).toBe(409);
    expect((await f.fila('?limite=1')).json()).toMatchObject({
      total: 0,
      itens: [],
    });
    expect((await f.fila('?estado=INVALIDADA&limite=1')).json()).toMatchObject({
      total: 1,
      itens: [{ id }],
    });
    expect(
      (await f.fila('?estado=INVALIDADA&limite=1&pagina=2')).json(),
    ).toMatchObject({ total: 1, itens: [] });
    expect(await f.detalhe()).toMatchObject({
      estado: 'EM_ANDAMENTO',
      comercial: {
        estadoAprovacao: 'INVALIDADA',
        elegivelComercialmente: false,
      },
    });
    expect((await f.decidir(id)).statusCode).toBe(409);
    expect(
      await database.aprovacaoComercialVenda.count({
        where: { estado: 'PENDENTE' },
      }),
    ).toBe(1);
    expect(
      (await f.get(f.vendas + '?estado=AGUARDANDO_APROVACAO_DESCONTO')).json()
        .total,
    ).toBe(0);
    expect(
      (await f.get(f.vendas + '?estado=EM_ANDAMENTO')).json(),
    ).toMatchObject({ total: 1, itens: [{ estado: 'EM_ANDAMENTO' }] });
    const nova = await f.solicitar(4);
    expect(nova.statusCode, nova.body).toBe(201);
    expect((await f.fila()).json().total).toBe(1);
    expect(
      await database.aprovacaoComercialVenda.count({
        where: { estado: 'INVALIDADA' },
      }),
    ).toBe(1);
    expect(
      (await f.decidir(nova.json().carrinho.aprovacaoId, 'APROVAR', 5))
        .statusCode,
    ).toBe(200);
    expect((await f.politica(f.limites('EMPRESA', 1))).statusCode).toBe(200);
    await expect(f.validar()).rejects.toThrow();
  });

  it('MVP-17 sobrescrita mantém hash após mudança de empresa e prazo, autoaprovação explícita', async () => {
    const f = await comercial();
    const filial = await f.politica(f.limites('FILIAL'));
    expect(filial.statusCode, filial.body).toBe(200);
    expect(
      (await f.ajustar(f.ajuste(), f.admin.headers)).json().carrinho
        .elegivelComercialmente,
    ).toBe(false);
    const id = (await f.solicitar(3, f.admin.headers)).json().carrinho
      .aprovacaoId;
    const antes = await database.aprovacaoComercialVenda.findUniqueOrThrow({
      where: { id },
    });
    expect(
      (await f.politica(f.limites('EMPRESA', 0, '100.00'))).statusCode,
    ).toBe(200);
    expect(
      (
        await f.politica({
          ...controle(0),
          escopo: 'FILIAL',
          prazoReservaMinutos: 30,
        })
      ).statusCode,
    ).toBe(200);
    const politica = (
      await f.get(f.vendas + '/politica', f.admin.headers)
    ).json();
    expect(politica.comercial.efetiva.id).toBe(filial.json().id);
    expect(politica.prazoReservaMinutos).toBe(30);
    expect((await f.decidir(id)).json().carrinho.autoaprovacao).toBe(true);
    expect((await f.validar()).aprovacaoId).toBe(id);
    expect(
      (
        await database.aprovacaoComercialVenda.findUniqueOrThrow({
          where: { id },
        })
      ).hash,
    ).toBe(antes.hash);
    expect(
      (
        await database.eventoAuditoria.findFirstOrThrow({
          where: { acao: 'APROVAR_AJUSTE' },
        })
      ).depois,
    ).toMatchObject({ autoaprovacao: true });
    expect((await f.politica(f.limites('FILIAL', 1))).statusCode).toBe(200);
    await expect(f.validar()).rejects.toThrow();
  });

  it('MVP-17 rejeição persiste após flexibilização até revisão explícita', async () => {
    const f = await comercial();
    const id = await f.pendente();
    expect((await f.decidir(id, 'REJEITAR')).statusCode).toBe(200);
    expect((await f.politica(f.limites('EMPRESA', 0, '100'))).statusCode).toBe(
      200,
    );
    await expect(f.validar()).rejects.toThrow();
    expect(
      (await f.ajustar({ ...f.ajuste(5), valor: '100' })).json().carrinho,
    ).toMatchObject({ totalLiquido: '0.00', elegivelComercialmente: true });
    expect((await f.solicitar(6)).statusCode).toBe(409);
    expect((await f.validar()).totalLiquido).toBe('0.00');
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'REJEITAR_AJUSTE' },
      }),
    ).toBe(1);
  });

  it('MVP-17 revisão invalida pendência e redução incompatível reverte item e saldo', async () => {
    const f = await comercial();
    await f.pendente();
    expect(
      (await f.ajustar({ ...f.ajuste(4), modalidade: 'FIXO', valor: '20' }))
        .statusCode,
    ).toBe(200);
    const erro = await f.editar(5, 1);
    expect(erro.statusCode).toBe(409);
    expect(erro.json().message).toContain('Revise');
    await f.saldo(6, 2);
    expect(await f.detalhe()).toMatchObject({
      estado: 'EM_ANDAMENTO',
      versao: 5,
      comercial: { totalLiquido: '4.70', estadoAprovacao: 'INVALIDADA' },
    });
    expect(
      (await f.ajustar({ ...controle(5), tipo: 'SEM_AJUSTE' })).statusCode,
    ).toBe(200);
    expect((await f.editar(6, 1)).statusCode).toBe(200);
  });

  it('MVP-17 restringe ações administrativas, origem, filial, empresa, perfil e proprietário', async () => {
    const f = await comercial();
    const outro = await session('OPERACIONAL', f.empresaId, f.filialId);
    const global = await session('SUPER_ADMIN', null);
    expect((await f.ajustar(f.ajuste(), outro.headers)).statusCode).toBe(403);
    expect(
      (
        await f.ajustar(f.ajuste(), {
          ...f.op.headers,
          origin: 'https://invalido.test',
        })
      ).statusCode,
    ).toBe(403);
    expect((await f.politica(f.limites(), f.op.headers)).statusCode).toBe(403);
    expect((await f.fila('', global.headers)).statusCode).toBe(403);
    expect((await f.fila('', f.op.headers)).statusCode).toBe(403);
    const id = await f.pendente();
    expect((await f.decidir(id, 'APROVAR', 4, f.op.headers)).statusCode).toBe(
      403,
    );
    const b = await loja();
    expect((await f.fila('', b.admin.headers)).statusCode).toBe(403);
    expect(
      (
        await f.get(
          f.vendas.replace(f.filialId, f.filiais[1].id) + '/aprovacoes',
          f.admin.headers,
        )
      ).json().total,
    ).toBe(0);
    expect(
      (
        await f.get(
          f.vendas.replace(f.filialId, f.filiais[2].id) + '/aprovacoes',
          f.admin.headers,
        )
      ).statusCode,
    ).toBe(403);
    for (const [empresa, filial, ator] of [
      [b.empresaId, b.filialId, b.admin.user.id],
      [f.empresaId, f.filiais[1].id, f.admin.user.id],
    ]) {
      await withRuntimeContext(empresa, filial, ator, async (c) => {
        expect(
          (await c.query('SELECT id FROM aprovacoes_comerciais_venda'))
            .rowCount,
        ).toBe(0);
      });
    }
    const tentar = (sql: string) =>
      withRuntimeContext(
        f.empresaId,
        f.filialId,
        f.op.user.id,
        (c) => c.query(sql),
        'OPERACIONAL',
      );
    expect(
      (await tentar('SELECT * FROM justificativas_fila_comercial')).rowCount,
    ).toBe(0);
    await expect(
      tentar('SELECT justificativa FROM aprovacoes_comerciais_venda'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      tentar(
        "UPDATE aprovacoes_comerciais_venda SET estado='APROVADA',decisao='APROVAR',decidida_em=now(),decisor_id=solicitante_id,autoaprovacao=true",
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      tentar("UPDATE aprovacoes_comerciais_venda SET fotografia='{}'"),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      tentar('UPDATE politicas_comerciais_venda SET versao=1'),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      pool.query("UPDATE aprovacoes_comerciais_venda SET hash=repeat('a',64)"),
    ).rejects.toMatchObject({ code: '23514' });
    await database.empresa.update({
      where: { id: f.empresaId },
      data: { status: 'BLOQUEADA' },
    });
    expect([401, 403]).toContain((await f.fila()).statusCode);
  });

  it.each(['cancelar', 'expirar'] as const)(
    'MVP-17 %s preserva decisão e impede reativação',
    async (acao) => {
      const f = await comercial();
      const id = await f.pendente();
      expect((await f.decidir(id)).statusCode).toBe(200);
      if (acao === 'cancelar')
        expect((await f.cancelarVenda(5)).statusCode).toBe(200);
      else {
        await f.vencer();
        const job = processador();
        try {
          expect(await job.executar()).toBe(1);
        } finally {
          await job.onModuleDestroy();
        }
      }
      expect(
        await database.aprovacaoComercialVenda.findUnique({ where: { id } }),
      ).toMatchObject({ estado: 'INVALIDADA', decisao: 'APROVAR' });
      await expect(
        pool.query(
          "UPDATE aprovacoes_comerciais_venda SET estado='APROVADA',invalidada_em=null,motivo_invalidacao=null",
        ),
      ).rejects.toMatchObject({ code: '23514' });
      await f.saldo(8, 0);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'INVALIDAR_APROVACAO' },
        }),
      ).toBe(1);
    },
  );

  it('MVP-17 rollback da decisão por falha de auditoria e repetição após perda da resposta', async () => {
    const f = await comercial();
    const id = await f.pendente();
    const cmd = controle(4);
    const confirmar = () => f.decidir(id, 'APROVAR', 4, f.admin.headers, cmd);
    await pool.query(`CREATE FUNCTION falha_comercial() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'teste'; END $$;
      CREATE TRIGGER falha_comercial BEFORE INSERT ON eventos_auditoria FOR EACH ROW
      WHEN (NEW.acao='APROVAR_AJUSTE') EXECUTE FUNCTION falha_comercial();`);
    try {
      expect((await confirmar()).statusCode).toBe(500);
    } finally {
      await pool.query(
        'DROP TRIGGER falha_comercial ON eventos_auditoria; DROP FUNCTION falha_comercial()',
      );
    }
    expect((await f.fila()).json().total).toBe(1);
    expect((await f.detalhe()).versao).toBe(4);
    const respostas = await Promise.all([confirmar(), confirmar()]);
    expect(
      respostas
        .map((r) => r.json().repetida)
        .sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    expect(
      (await f.decidir(id, 'REJEITAR', 4, f.admin.headers, cmd)).statusCode,
    ).toBe(409);
  });

  it.each([
    'rejeicao',
    'aprovacao',
    'ajuste',
    'cancelamento',
    'politica',
    'expiracao',
  ] as const)(
    'MVP-17 disputa solicitação e decisão versus %s',
    async (disputa) => {
      const f = await comercial();
      expect((await f.ajustar()).statusCode).toBe(200);
      const pedidos = await Promise.all([f.solicitar(), f.solicitar()]);
      expect(pedidos.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      const id = pedidos.find((r) => r.statusCode === 201)!.json()
        .carrinho.aprovacaoId;
      if (disputa === 'expiracao') {
        await f.vencer();
        const job = processador();
        try {
          const [r, n] = await Promise.all([f.decidir(id), job.executar()]);
          expect(r.statusCode).toBe(409);
          if (!n) expect(await job.executar()).toBe(1);
          expect(
            await database.aprovacaoComercialVenda.count({
              where: { estado: 'INVALIDADA' },
            }),
          ).toBe(1);
        } finally {
          await job.onModuleDestroy();
        }
        return;
      }
      if (disputa === 'politica') {
        const [r, a, b] = await Promise.all([
          f.decidir(id),
          f.politica(f.limites()),
          f.politica(f.limites()),
        ]);
        expect([a.statusCode, b.statusCode].sort((a, b) => a - b)).toEqual([
          200, 409,
        ]);
        expect([200, 409]).toContain(r.statusCode);
        await expect(f.validar()).rejects.toThrow();
        return;
      }
      const [a, b] = await Promise.all([
        f.decidir(id),
        disputa === 'ajuste'
          ? f.ajustar(f.ajuste(4))
          : disputa === 'cancelamento'
            ? f.cancelarVenda(4)
            : f.decidir(id, disputa === 'rejeicao' ? 'REJEITAR' : 'APROVAR'),
      ]);
      expect([a.statusCode, b.statusCode].sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      expect(
        await database.aprovacaoComercialVenda.count({
          where: { estado: 'PENDENTE' },
        }),
      ).toBe(0);
    },
  );

  it('MVP-16 serializa a última quantidade e recupera o resultado após cancelamento', async () => {
    const f = await carrinho(1);
    const outro = await f.abrir();
    const segundo = { ...f.item, chaveIdempotencia: randomUUID() };
    const respostas = await Promise.all([
      f.adicionar(),
      f.adicionar(outro, segundo),
    ]);
    expect(
      respostas.map((r) => r.statusCode).sort((a, b) => a - b),
      respostas.map((r) => r.body).join(),
    ).toEqual([201, 409]);
    const indice = respostas.findIndex((r) => r.statusCode === 201);
    const id = indice ? outro : f.id;
    const item = indice ? segundo : f.item;
    await f.saldo(0, 1);
    const terceiro = await session('OPERACIONAL', f.empresaId, f.filialId);
    const cancelar = { chaveIdempotencia: randomUUID(), versaoEsperada: 2 };
    const rota = f.vendas + '/' + id + '/cancelamento';
    expect((await post(terceiro.headers, rota, cancelar)).statusCode).toBe(403);
    const r = await post(f.admin.headers, rota, cancelar);
    expect(r.statusCode, r.body).toBe(200);
    expect((await post(f.admin.headers, rota, cancelar)).json().repetida).toBe(
      true,
    );
    expect((await f.adicionar(id, item)).json()).toEqual({
      ...respostas[indice].json(),
      repetida: true,
    });
    expect((await f.adicionar(id, { ...item, quantidade: 2 })).statusCode).toBe(
      409,
    );
    expect(
      await database.reservaVenda.count({ where: { estado: 'LIBERADA' } }),
    ).toBe(1);
    await f.saldo(1, 0);
  });

  it('MVP-16 aplica política, preserva preço e prazo, fraciona e remove sem renovar', async () => {
    const f = await carrinho(6);
    const politica = f.vendas + '/politica';
    const get = () => f.get(politica, f.admin.headers);
    const alterar = (
      escopo: string,
      prazoReservaMinutos: number,
      versaoEsperada = 0,
    ) =>
      requisitar({
        method: 'PUT',
        url: politica,
        headers: f.admin.headers,
        payload: {
          escopo,
          prazoReservaMinutos,
          versaoEsperada,
          chaveIdempotencia: randomUUID(),
        },
      });
    expect((await f.get(politica)).statusCode).toBe(403);
    expect((await get()).json().prazoReservaMinutos).toBe(15);
    expect((await alterar('EMPRESA', 120)).statusCode).toBe(200);
    expect((await alterar('EMPRESA', 15)).statusCode).toBe(409);
    expect((await get()).json().prazoReservaMinutos).toBe(120);
    expect((await alterar('FILIAL', 5)).statusCode).toBe(200);
    expect((await get()).json().prazoReservaMinutos).toBe(5);
    const primeiro = await f.adicionar(f.id, { ...f.item, quantidade: 3 });
    expect(primeiro.statusCode, primeiro.body).toBe(201);
    const { venda, carrinho: itensVenda } = primeiro.json();
    expect(
      Math.abs(Date.parse(venda.expiraEm) - Date.now() - 300000),
    ).toBeLessThan(10000);
    await alterar('FILIAL', 30, 1);
    await database.produto.update({
      where: { id: f.produtoId },
      data: { nome: 'Novo nome', precoVenda: '99.00' },
    });
    const url = f.url + '/itens/' + itensVenda.itemId;
    const editar = (versaoEsperada: number, quantidade: number) =>
      requisitar({
        method: 'PATCH',
        url,
        headers: f.op.headers,
        payload: {
          versaoEsperada,
          quantidade,
          chaveIdempotencia: randomUUID(),
        },
      });
    const aumento = await editar(2, 5);
    expect(aumento.statusCode, aumento.body).toBe(200);
    expect(aumento.json().carrinho.itens[0]).toMatchObject({
      nomeProduto: 'Capa',
      precoUnitario: '12.35',
      quantidade: 5,
    });
    expect(aumento.json().carrinho.subtotal).toBe('61.75');
    await f.saldo(1, 5);
    expect((await editar(3, 4)).statusCode).toBe(200);
    await f.saldo(2, 4);
    expect(
      await database.reservaVenda.count({
        where: { estado: 'LIBERADA', quantidade: 1, origemId: { not: null } },
      }),
    ).toBe(1);
    const remover = () =>
      requisitar({
        method: 'DELETE',
        url,
        headers: {
          ...f.op.headers,
          'idempotency-key': f.item.chaveIdempotencia,
          'x-versao-esperada': '4',
        },
      });
    expect((await remover()).statusCode).toBe(409);
    const resposta = await requisitar({
      method: 'DELETE',
      url,
      headers: {
        ...f.op.headers,
        'idempotency-key': randomUUID(),
        'x-versao-esperada': '4',
      },
    });
    expect(resposta.statusCode, resposta.body).toBe(200);
    expect(resposta.json().venda.expiraEm).toBe(venda.expiraEm);
    expect(resposta.json().carrinho.itens).toEqual([]);
    await f.saldo(6, 0);
    expect(
      (
        await f.adicionar(f.id, {
          ...f.item,
          versaoEsperada: 5,
          chaveIdempotencia: randomUUID(),
        })
      ).json().venda.expiraEm,
    ).toBe(venda.expiraEm);
  });

  it('MVP-16 isola reservas e políticas, protege o produto e mantém o saldo histórico do movimento', async () => {
    const f = await carrinho(1);
    const outra = await loja();
    const config = {
      escopo: 'FILIAL',
      prazoReservaMinutos: 12,
      versaoEsperada: 0,
      chaveIdempotencia: randomUUID(),
    };
    const configurar = (headers = f.admin.headers) =>
      requisitar({
        method: 'PUT',
        url: f.vendas + '/politica',
        headers,
        payload: config,
      });
    expect((await configurar(f.op.headers)).statusCode).toBe(403);
    expect((await configurar()).json()).toMatchObject({
      versao: 1,
      repetida: false,
    });
    expect((await configurar()).json()).toMatchObject({
      versao: 1,
      repetida: true,
    });
    expect((await f.adicionar()).statusCode).toBe(201);
    expect(
      (await post(f.admin.headers, f.url + '/itens', f.item)).statusCode,
    ).toBe(409);
    expect((await f.get(f.url)).json()).toMatchObject({
      subtotal: '12.35',
      itens: [{ reservas: [{ estado: 'ATIVA' }] }],
    });
    expect(
      (
        await requisitar({
          method: 'DELETE',
          url: f.base + '/produtos/' + f.produtoId,
          headers: f.admin.headers,
        })
      ).statusCode,
    ).toBe(409);
    for (const [empresa, filial, ator] of [
      [f.empresaId, f.filiais[1].id, f.admin.user.id],
      [outra.empresaId, outra.filialId, outra.admin.user.id],
    ]) {
      await withRuntimeContext(empresa, filial, ator, async (c) => {
        expect((await c.query('SELECT id FROM reservas_venda')).rowCount).toBe(
          0,
        );
        expect(
          (await c.query('SELECT versao FROM politicas_reserva')).rowCount,
        ).toBe(0);
      });
    }
    const entradaNova = entrada(f.produtoId, { localId: f.localId });
    const receber = () =>
      post(f.admin.headers, f.base + '/estoque/movimentos', entradaNova);
    expect((await receber()).json().saldo).toMatchObject({
      disponivel: 1,
      reservado: 1,
      emTransito: 0,
    });
    expect((await f.cancelar()).statusCode).toBe(200);
    expect((await receber()).json()).toMatchObject({
      repetido: true,
      saldo: { disponivel: 1, reservado: 1, emTransito: 0 },
    });
    await f.saldo(2, 0);
  });

  it('MVP-16 protege origem, correção, saída e ajuste mesmo havendo saldo na filial', async () => {
    const f = await carrinho(4);
    const destino = (
      await post(f.admin.headers, f.base + '/locais', {
        codigo: 'D',
        descricao: 'Depósito',
      })
    ).json().id as string;
    const mover = (extra: Record<string, unknown> = {}) =>
      post(f.admin.headers, f.base + '/locais/movimentos', {
        origemLocalId: f.localId,
        destinoLocalId: destino,
        produtoId: f.produtoId,
        quantidade: 1,
        chaveIdempotencia: randomUUID(),
        ...extra,
      });
    const mov = await mover({ quantidade: 2 });
    expect(mov.statusCode, mov.body).toBe(201);
    expect(
      (await f.adicionar(f.id, { ...f.item, quantidade: 2 })).statusCode,
    ).toBe(201);
    await f.saldo(2, 2);
    expect(
      (
        await f.adicionar(await f.abrir(), {
          ...f.item,
          chaveIdempotencia: randomUUID(),
        })
      ).statusCode,
    ).toBe(409);
    expect((await mover()).statusCode).toBe(409);
    expect(
      (
        await mover({
          movimentoOriginalId: mov.json().movimento.id,
          justificativa: 'Correção',
        })
      ).statusCode,
    ).toBe(409);
    for (const dados of [
      { tipo: 'SAIDA', destino: 'Retirada' },
      { tipo: 'AJUSTE', sentido: 'REDUCAO', justificativa: 'Contagem' },
    ]) {
      const r = await post(f.admin.headers, f.base + '/estoque/movimentos', {
        ...dados,
        chaveIdempotencia: randomUUID(),
        produtoId: f.produtoId,
        localId: f.localId,
        quantidade: 1,
        classificacao: 'PROPRIO_LOJA',
      });
      expect(r.statusCode, r.body).toBe(409);
    }
    expect(
      (await f.get(f.base + '/estoque/saldos?paraVenda=true')).json().itens[0],
    ).toMatchObject({ fisico: 4, disponivel: 2, reservado: 2 });
    expect(
      (await f.get(f.base + '/locais/saldos?localId=' + f.localId)).json()
        .itens[0],
    ).toMatchObject({ quantidade: 2, disponivel: 0, reservado: 2 });
    const reservaDestino = await f.adicionar(await f.abrir(), {
      ...f.item,
      chaveIdempotencia: randomUUID(),
      localId: destino,
      quantidade: 2,
    });
    expect(reservaDestino.statusCode, reservaDestino.body).toBe(201);
    await f.saldo(0, 4);
    const inativar = await requisitar({
      method: 'PATCH',
      url: f.base + '/locais/' + destino,
      headers: f.admin.headers,
      payload: { ativo: false },
    });
    expect(inativar.statusCode, inativar.body).toBe(409);
    await f.saldo(0, 4);
  });

  it('MVP-16 congela e retoma após reinício, com expiração única contra edição e cancelamento', async () => {
    const f = await carrinho();
    const primeiro = await f.adicionar();
    expect(primeiro.statusCode, primeiro.body).toBe(201);
    await f.vencer();
    const job = processador();
    try {
      await database.filial.update({
        where: { id: f.filialId },
        data: { ativa: false },
      });
      expect(await job.executar()).toBe(0);
      await database.filial.update({
        where: { id: f.filialId },
        data: { ativa: true },
      });
      await database.empresa.update({
        where: { id: f.empresaId },
        data: { status: 'BLOQUEADA' },
      });
      expect(await job.executar()).toBe(0);
      await f.saldo(2, 1);
    } finally {
      await job.onModuleDestroy();
    }
    await database.empresa.update({
      where: { id: f.empresaId },
      data: { status: 'ATIVA' },
    });
    Object.assign(f.op.headers, (await autenticar(f.op.user)).headers);
    expect(
      (await f.vincular(f.id, { ...cliente(), versaoEsperada: 2 })).statusCode,
    ).toBe(409);
    const a = processador(),
      b = processador();
    try {
      const [n, m, cancelamento, edicao] = await Promise.all([
        a.executar(),
        b.executar(),
        f.cancelar(),
        f.adicionar(f.id, {
          ...f.item,
          versaoEsperada: 2,
          chaveIdempotencia: randomUUID(),
        }),
      ]);
      // SKIP LOCKED permite que ambas as instâncias encontrem o comando humano
      // ainda sob lock. O ciclo seguinte deve recuperar exatamente essa pendência.
      const retomada = await Promise.all([a.executar(), b.executar()]);
      expect(n + m + retomada[0] + retomada[1]).toBe(1);
      expect(await Promise.all([a.executar(), b.executar()])).toEqual([0, 0]);
      expect(
        await database.reservaVenda.count({
          where: { vendaId: f.id, estado: 'EXPIRADA' },
        }),
      ).toBe(1);
      expect(cancelamento.statusCode).toBe(409);
      expect(edicao.statusCode).toBe(409);
      expect((await f.get(f.url)).json()).toMatchObject({
        estado: 'EXPIRADA',
        versao: 3,
      });
      expect((await f.adicionar()).json()).toEqual({
        ...primeiro.json(),
        repetida: true,
      });
      expect(
        (await f.get(f.url + '/historico')).json().itens.at(-1),
      ).toMatchObject({ acao: 'EXPIRAR_VENDA', atorUsuarioId: null });
      expect(
        await database.eventoAuditoria.count({
          where: { entidadeId: f.id, atorTipo: 'SISTEMA' },
        }),
      ).toBe(1);
      await f.saldo(3, 0);
    } finally {
      await a.onModuleDestroy();
      await b.onModuleDestroy();
    }
  });

  it('MVP-16 reverte reserva e expiração com falha de auditoria e permite retomada', async () => {
    const f = await carrinho();
    const job = processador();
    async function falhar() {
      await pool.query(`CREATE FUNCTION falha_reserva() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'teste'; END $$;
      CREATE TRIGGER falha_reserva BEFORE INSERT ON eventos_auditoria FOR EACH ROW
      WHEN (NEW.entidade='VENDA') EXECUTE FUNCTION falha_reserva();`);
    }
    async function restaurar() {
      await pool.query(
        'DROP TRIGGER falha_reserva ON eventos_auditoria; DROP FUNCTION falha_reserva()',
      );
    }
    try {
      await falhar();
      try {
        expect((await f.adicionar()).statusCode).toBe(500);
      } finally {
        await restaurar();
      }
      expect(await database.itemVenda.count()).toBe(0);
      await f.saldo(3, 0);
      const r = await f.adicionar();
      expect(r.statusCode, r.body).toBe(201);
      await f.vencer();
      await falhar();
      try {
        await expect(job.executar()).rejects.toThrow();
      } finally {
        await restaurar();
      }
      await f.saldo(2, 1);
      expect(
        await database.reservaVenda.count({ where: { estado: 'ATIVA' } }),
      ).toBe(1);
      expect(await job.executar()).toBe(1);
      await f.saldo(3, 0);
    } finally {
      await job.onModuleDestroy();
    }
  });

  it('MVP-16 disputa a fronteira de consumo sob lock e rejeita o vencimento após espera', async () => {
    const f = await carrinho();
    const r = await f.adicionar();
    expect(r.statusCode, r.body).toBe(201);
    const repo = app.get(VendasRepository);
    const ctx = {
      scope: 'FILIAL',
      access: 'READ_WRITE',
      perfil: 'OPERACIONAL',
      usuarioId: f.op.user.id,
      [sessaoInterna]: f.op.sessaoId,
      empresaId: f.empresaId,
      filialId: f.filialId,
      state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
    } as FilialAuthorizationContext;
    const job = processador();
    try {
      await repo.transaction(ctx, 'escrita', async (tx) => {
        expect(await tx.prepararConsumo(f.id, 2)).toHaveLength(1);
      });
      await pool.query(
        "UPDATE vendas SET expira_em=date_trunc('milliseconds',clock_timestamp())+interval '700 milliseconds' WHERE id=$1",
        [f.id],
      );
      await pool.query(
        'UPDATE reservas_venda SET expira_em=v.expira_em FROM vendas v WHERE v.id=venda_id AND v.id=$1',
        [f.id],
      );
      await barreira(
        'SELECT id FROM produtos WHERE id=$1 FOR UPDATE',
        f.produtoId,
        async (_pid, confirmar) => {
          const final = repo.transaction(ctx, 'escrita', (tx) =>
            tx.prepararConsumo(f.id, 2),
          );
          const rejeitada = operacoes.acompanhar(
            expect(final).rejects.toThrow('Prazo da venda vencido'),
          );
          await esperar(800, undefined, { signal: sinalCaso });
          expect(await job.executar()).toBe(0);
          await confirmar();
          await rejeitada;
        },
      );
      expect(await job.executar()).toBe(1);
      await f.saldo(3, 0);
    } finally {
      await job.onModuleDestroy();
    }
  });

  it.each([
    { cpf: '52998224725', projecao: { cpf: '529.982.247-25' }, invalido: { cpf: '52998224724' } },
    { documento: '12ABC34501DE35', projecao: { cnpj: '12.ABC.345/01DE-35' }, invalido: { documento: '12ABC34501DE36' } },
  ])('isola filiais, empresas e documento sob runtime, inclusive na reutilização do cadastro ($projecao)', async ({ projecao, invalido, ...documento }) => {
    const a = await loja(),
      b = await loja();
    const busca = (f: typeof a, body = documento) =>
      post(f.op.headers, f.vendas + '/clientes/busca', body);
    const vinculo = () => {
      const { cpf: _cpf, ...dados } = cliente();
      return { ...dados, ...documento };
    };
    const venda = async (f: typeof a) =>
      (await post(f.op.headers, f.vendas, f.iniciar())).json().venda
        .id as string;
    const id = await venda(a);
    const ids = [id, await venda(a)];
    const resultados = await Promise.all(
      ids.map((v) => a.vincular(v, vinculo())),
    );
    expect(resultados[0].json().venda.clienteId).toEqual(
      resultados[1].json().venda.clienteId,
    );
    expect((await busca(a, invalido)).statusCode).toBe(400);
    expect((await busca(a)).json().cliente).toMatchObject({
      nome: 'Ana',
      ...projecao,
    });
    expect((await busca(b)).json()).toEqual({ cliente: null });
    expect((await b.get(b.vendas + '/' + id)).statusCode).toBe(404);
    expect((await b.get(a.vendas)).statusCode).toBe(403);
    const norte = a.vendas.replace(a.filialId, a.filiais[1].id);
    expect((await a.get(norte)).statusCode).toBe(403);
    expect((await a.get(norte, a.admin.headers)).json().total).toBe(0);
    expect((await post(a.admin.headers, norte, a.iniciar())).statusCode).toBe(
      409,
    );
    expect(
      (await post(b.admin.headers, b.vendas, a.iniciar())).statusCode,
    ).toBe(409);
    await withRuntimeContext(
      a.empresaId,
      a.filiais[1].id,
      a.admin.user.id,
      async (c) => {
        expect((await c.query('SELECT * FROM vendas')).rowCount).toBe(0);
        expect((await c.query('SELECT * FROM chaves_vendas')).rowCount).toBe(0);
      },
    );
    await withRuntimeContext(
      b.empresaId,
      b.filialId,
      b.admin.user.id,
      async (c) => {
        expect((await c.query('SELECT * FROM clientes')).rowCount).toBe(0);
        expect((await c.query('SELECT * FROM vendas')).rowCount).toBe(0);
      },
    );
    const idB = await venda(b);
    expect((await b.vincular(idB, vinculo())).statusCode).toBe(200);
    expect(await database.cliente.count()).toBe(2);
    await expect(
      pool.query('UPDATE vendas SET caixa_id=$1 WHERE id=$2', [b.caixaId, id]),
    ).rejects.toMatchObject({ code: '23503' });
    await expect(
      pool.query('UPDATE vendas SET versao=0 WHERE id=$1', [id]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query("UPDATE vendas SET estado='CONCLUIDA' WHERE id=$1", [id]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('serializa abertura de venda com fechamento e recusa novas vendas em caixa fechado', async () => {
    const f = await loja();
    const [venda, fechamento] = await Promise.all([
      post(f.op.headers, f.vendas, f.iniciar()),
      post(f.admin.headers, f.base + '/caixas/' + f.caixaId + '/fechamento', {
        chaveIdempotencia: randomUUID(),
        contagens: contagens('0.00'),
      }),
    ]);
    expect(fechamento.statusCode).toBe(201);
    expect([201, 409]).toContain(venda.statusCode);
    expect(
      (await post(f.admin.headers, f.vendas, f.iniciar())).statusCode,
    ).toBe(409);
    expect(await database.venda.count()).toBe(venda.statusCode === 201 ? 1 : 0);
  });

  it('reverte cliente, versão, chave e criação quando a auditoria falha', async () => {
    const f = await loja();
    const id = (await post(f.op.headers, f.vendas, f.iniciar())).json().venda
      .id as string;
    await pool.query(`CREATE FUNCTION vendas_falha_auditoria() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'teste'; END $$;
      CREATE TRIGGER vendas_falha BEFORE INSERT ON eventos_auditoria FOR EACH ROW
      WHEN (NEW.entidade='VENDA') EXECUTE FUNCTION vendas_falha_auditoria();`);
    try {
      expect((await f.vincular(id, cliente())).statusCode).toBe(500);
      expect((await post(f.op.headers, f.vendas, f.iniciar())).statusCode).toBe(
        500,
      );
      expect(await database.venda.count()).toBe(1);
      expect(await database.cliente.count()).toBe(0);
      expect(await database.chaveVenda.count()).toBe(1);
      expect((await f.get(f.vendas + '/' + id)).json().versao).toBe(1);
      // Cadastro preexistente vazio deve voltar ao estado anterior se a auditoria falhar.
      await database.cliente.create({
        data: { empresaId: f.empresaId, cpf: '52998224725' },
      });
      expect((await f.vincular(id, cliente())).statusCode).toBe(500);
      expect(await database.cliente.findFirstOrThrow()).toMatchObject({
        nome: null,
        telefone: null,
      });
      expect(await database.chaveVenda.count()).toBe(1);
      expect((await f.get(f.vendas + '/' + id)).json().versao).toBe(1);
    } finally {
      await pool.query(
        'DROP TRIGGER vendas_falha ON eventos_auditoria; DROP FUNCTION vendas_falha_auditoria()',
      );
    }
  });

  it('usa o mesmo catálogo para quantidades e UUIDs com ou sem identificador', async () => {
    const f = await loja();
    const { empresaId, filialId, base } = f;
    const criar = async (
      nome: string,
      controleEstoque = 'QUANTIDADE',
      codigoBarras?: string,
    ) => {
      const r = await post(f.admin.headers, base + '/produtos', {
        nome,
        controleEstoque,
        codigoBarras,
        precoVenda: '123.45',
        precoCusto: '100.00',
        categoriaId: f.categoria.id,
      });
      expect(r.statusCode, r.body).toBe(201);
      return r.json().id as string;
    };
    const local = await database.localEstoque.findFirstOrThrow({
      where: { empresaId, filialId, protegido: true },
    });
    const receber = async (
      produtoId: string,
      extra: Record<string, unknown> = {},
    ) => {
      const r = await post(
        f.admin.headers,
        base + '/estoque/movimentos',
        entrada(produtoId, { localId: local.id, ...extra }),
      );
      expect(r.statusCode, r.body).toBe(201);
    };
    const buscar = async (path: string) => {
      const r = await f.get(base + '/' + path);
      expect(r.statusCode, r.body).toBe(200);
      return r.json();
    };
    const sofa = await criar('Sofá');
    await receber(sofa, { quantidade: 3 });
    await receber(await criar('Camiseta'));
    await receber(await criar('Acessório', 'QUANTIDADE', '001234'));
    await criar('Sofá sem estoque');
    await receber(await criar('Em terceiros'), {
      localId: undefined,
      classificacao: 'PROPRIO_TERCEIRO',
    });
    const lista = 'produtos?paraVenda=true';
    expect((await buscar(lista + '&busca=sofá')).itens).toEqual([
      {
        id: sofa,
        nome: 'Sofá',
        controleEstoque: 'QUANTIDADE',
        codigoBarras: null,
        precoVenda: '123.45',
      },
    ]);
    expect((await buscar(lista + '&codigoBarras=1234')).total).toBe(0);
    expect((await buscar(lista + '&codigoBarras=001234')).total).toBe(1);
    const unidades = 'unidades-fisicas?paraVenda=true';
    const buscarImei = async (imei: string) => {
      const resposta = await post(f.op.headers, base + '/unidades-fisicas/busca', { imei });
      expect(resposta.statusCode, resposta.body).toBe(200);
      return resposta.json();
    };
    for (const [nome, imeis] of [
      ['Smartphone', ['490154203237518']],
      ['Peça individual', []],
      [
        'Aparelho com dois identificadores',
        ['356938035643809', '352099001761481'],
      ],
    ] as const) {
      const produtoId = await criar(nome, 'UNIDADES');
      const unidade = await post(f.admin.headers, base + '/unidades-fisicas', {
        produtoId,
        imeis,
      });
      expect(unidade.statusCode, unidade.body).toBe(201);
      const id = unidade.json().id as string;
      const filtro = unidades + '&produtoId=' + produtoId;
      expect((await buscar(filtro)).total).toBe(0);
      const rota = 'estoque/reconciliacao/' + produtoId;
      const diagnostico = (
        await f.get(base + '/' + rota, f.admin.headers)
      ).json();
      const confirmado = await post(f.admin.headers, base + '/' + rota, {
        base: diagnostico.base,
        chaveIdempotencia: randomUUID(),
        justificativa: 'Conferência física presencial',
        naoEncontradas: [],
        locais: diagnostico.locais
          .filter((l: { ativo: boolean }) => l.ativo)
          .map((l: { id: string }) => ({
            localId: l.id,
            contagem: l.id === local.id ? 1 : 0,
            unidadesIds: l.id === local.id ? [id] : [],
            novas: [],
          })),
      });
      expect(confirmado.statusCode, confirmado.body).toBe(201);
      // UUID segue como identidade; IMEIs opcionais e ordenados, [] quando ausentes.
      expect((await buscar(filtro)).itens).toEqual([
        { id, produtoId, localAtualId: local.id, imeis: [...imeis].sort() },
      ]);
      if (imeis.length === 2) {
        const vendas = await Promise.all(
          imeis.map(async (imei) => {
            const u = (await buscarImei(imei)).itens[0];
            expect(u.id).toBe(id);
            const v = await post(f.op.headers, f.vendas, f.iniciar());
            return { url: f.vendas + '/' + v.json().venda.id, unidadeId: u.id };
          }),
        );
        const respostas = await Promise.all(
          vendas.map((v) =>
            post(f.op.headers, v.url + '/itens', {
              chaveIdempotencia: randomUUID(),
              versaoEsperada: 1,
              produtoId,
              localId: local.id,
              quantidade: 1,
              unidadesIds: [v.unidadeId],
            }),
          ),
        );
        expect(
          respostas.map((r) => r.statusCode).sort((a, b) => a - b),
          respostas.map((r) => r.body).join(),
        ).toEqual([201, 409]);
        expect((await buscar(filtro)).total).toBe(0);
        const conferir = async (presente: boolean) => {
          const d = (await f.get(base + '/' + rota, f.admin.headers)).json();
          return post(f.admin.headers, base + '/' + rota, {
            base: d.base,
            chaveIdempotencia: randomUUID(),
            justificativa: 'Conferência com unidade reservada',
            naoEncontradas: presente ? [] : [id],
            locais: d.locais
              .filter((l: { ativo: boolean }) => l.ativo)
              .map((l: { id: string }) => ({
                localId: l.id,
                contagem: presente && l.id === local.id ? 1 : 0,
                unidadesIds: presente && l.id === local.id ? [id] : [],
                novas: [],
              })),
          });
        };
        const retirada = await conferir(false);
        expect(retirada.statusCode, retirada.body).toBe(409);
        const ok = await conferir(true);
        expect(ok.statusCode, ok.body).toBe(201);
        expect(
          await database.saldoEstoque.findFirstOrThrow({
            where: { produtoId, classificacao: 'PROPRIO_LOJA' },
          }),
        ).toMatchObject({ quantidadeReservada: 1, quantidadeDisponivel: 0 });
        const vencedor =
          vendas[respostas.findIndex((r) => r.statusCode === 201)];
        const criarUnidade = async () =>
          (
            await post(f.admin.headers, base + '/unidades-fisicas', {
              produtoId,
              imeis: [],
            })
          ).json().id as string;
        const segunda = await criarUnidade(),
          terceira = await criarUnidade();
        const d = (await f.get(base + '/' + rota, f.admin.headers)).json();
        const incluir = await post(f.admin.headers, base + '/' + rota, {
          base: d.base,
          chaveIdempotencia: randomUUID(),
          justificativa: 'Conferência de mais duas unidades',
          naoEncontradas: [],
          locais: d.locais
            .filter((l: { ativo: boolean }) => l.ativo)
            .map((l: { id: string }) => ({
              localId: l.id,
              contagem: l.id === local.id ? 3 : 0,
              unidadesIds: l.id === local.id ? [id, segunda, terceira] : [],
              novas: [],
            })),
        });
        expect(incluir.statusCode, incluir.body).toBe(201);
        const original = respostas
          .find((r) => r.statusCode === 201)!
          .json().carrinho;
        const editar = (versaoEsperada: number, outra: string) =>
          requisitar({
            method: 'PATCH',
            url: vencedor.url + '/itens/' + original.itemId,
            headers: f.op.headers,
            payload: {
              versaoEsperada,
              chaveIdempotencia: randomUUID(),
              quantidade: 2,
              unidadesIds: [id, outra],
            },
          });
        const aumentar = await editar(2, segunda);
        expect(aumentar.statusCode, aumentar.body).toBe(200);
        const troca = await editar(3, terceira);
        expect(troca.statusCode, troca.body).toBe(200);
        expect(troca.json().carrinho.itens[0].reservas).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: original.itens[0].reservas[0].id,
              estado: 'ATIVA',
            }),
            expect.objectContaining({ unidadeId: segunda, estado: 'LIBERADA' }),
            expect.objectContaining({ unidadeId: terceira, estado: 'ATIVA' }),
          ]),
        );
        expect((await buscar(filtro)).itens).toEqual([
          expect.objectContaining({ id: segunda }),
        ]);
        const ajuste = await requisitar({
          method: 'PUT',
          url: vencedor.url + '/ajuste-comercial',
          headers: f.op.headers,
          payload: {
            ...controle(4),
            tipo: 'DESCONTO',
            modalidade: 'PERCENTUAL',
            valor: '1.00',
          },
        });
        expect(ajuste.statusCode, ajuste.body).toBe(200);
        const pedido = await post(f.op.headers, vencedor.url + '/aprovacoes', {
          ...controle(5),
          justificativa: 'Unidades',
        });
        const aprovacaoId = pedido.json().carrinho.aprovacaoId;
        const fila = (
          await f.get(f.vendas + '/aprovacoes', f.admin.headers)
        ).json();
        expect(fila.itens[0].fotografia.itens[0].unidadesIds).toEqual(
          [id, terceira].sort(),
        );
        expect(
          (
            await post(
              f.admin.headers,
              vencedor.url + '/aprovacoes/' + aprovacaoId + '/decisao',
              { ...controle(6), decisao: 'APROVAR' },
            )
          ).statusCode,
        ).toBe(200);
        expect(
          (await editar(7, segunda)).json().carrinho.comercial.estadoAprovacao,
        ).toBe('INVALIDADA');
        expect(
          (
            await post(f.op.headers, vencedor.url + '/cancelamento', {
              versaoEsperada: 8,
              chaveIdempotencia: randomUUID(),
            })
          ).statusCode,
        ).toBe(200);
        expect((await buscar(filtro)).total).toBe(3);
      }
    }
    expect((await buscarImei('490154203237518')).itens).toEqual([
      expect.objectContaining({ imeis: ['490154203237518'] }),
    ]);
    expect((await buscar(lista + '&limite=2')).total).toBe(6);
    expect((await buscar('produtos')).total).toBe(8);
    const outra = await loja();
    expect(
      (
        await post(outra.op.headers, outra.base + '/unidades-fisicas/busca', { imei: '490154203237518' })
      ).json().total,
    ).toBe(0);
    expect(
      (
        await outra.get(outra.base + '/' + lista + '&codigoBarras=001234')
      ).json().total,
    ).toBe(0);
    expect((await post(f.op.headers, base + '/unidades-fisicas/busca', { imei: '123' })).statusCode).toBe(400);
    expect((await f.get(base + '/' + unidades + '&imei=490154203237518')).statusCode).toBe(400);
    expect((await post({ ...f.op.headers, origin: 'https://invalida.example' }, base + '/unidades-fisicas/busca', { imei: '490154203237518' })).statusCode).toBe(403);
    expect(
      (await buscar('locais/saldos?paraVenda=true&produtoId=' + sofa)).itens[0],
    ).toMatchObject({ quantidade: 3, disponivel: 3, reservado: 0 });
    expect(
      (await buscar('estoque/saldos?paraVenda=true&produtoId=' + sofa))
        .itens[0],
    ).toMatchObject({ fisico: 3, disponivel: 3, reservado: 0 });

    const codigoLongo = '490154203237518';
    const produtoLongo = await criar(codigoLongo, 'QUANTIDADE', codigoLongo);
    await receber(produtoLongo);
    for (const campo of ['codigoBarras', 'busca']) {
      const resposta = await post(f.op.headers, base + '/produtos/busca', { [campo]: codigoLongo });
      expect(resposta.statusCode, resposta.body).toBe(200);
      expect(resposta.headers['cache-control']).toBe('no-store');
      expect(resposta.json().itens).toEqual([expect.objectContaining({ id: produtoLongo })]);
      expect((await f.get(`${base}/${lista}&${campo}=${codigoLongo}`)).statusCode).toBe(400);
    }
  }, 15000);

  it('valida somente o alvo técnico conhecido, sem sessão, leitura geral ou escrita', async () => {
    const url = process.env.TEST_VENDAS_EXPIRACAO_URL;
    if (!url) throw new Error('Papel técnico do runner isolado obrigatório.');
    const f = await loja();
    const outro = await loja();
    const id = (await post(f.op.headers, f.vendas, f.iniciar())).json().venda
      .id as string;
    await post(f.op.headers, f.vendas, f.iniciar());
    const tecnico = new Pool({ connectionString: url, max: 1 });
    const client = await tecnico.connect();
    const validar = async (empresa: string, filial: string) =>
      (
        await client.query(
          'SELECT public.korus_validar_venda_expiracao($1,$2,$3) AS ok',
          [empresa, filial, id],
        )
      ).rows[0].ok;
    try {
      await client.query('SET ROLE korus_vendas_expiracao');
      expect((await client.query('SELECT id FROM vendas')).rowCount).toBe(0);
      await client.query('BEGIN');
      expect(await validar(outro.empresaId, outro.filialId)).toBe(false);
      expect(await validar(f.empresaId, f.filiais[1].id)).toBe(false);
      expect(await validar(f.empresaId, f.filialId)).toBe(true);
      expect((await client.query('SELECT id FROM vendas')).rows).toEqual([
        { id },
      ]);
      await client.query('COMMIT');
      expect((await client.query('SELECT id FROM vendas')).rowCount).toBe(0);
      for (const sql of [
        'SELECT cliente_id FROM vendas',
        'SELECT * FROM clientes',
        'SELECT * FROM saldos_estoque',
        'SELECT * FROM reservas_venda',
        'SELECT * FROM politicas_reserva',
        'SELECT * FROM politicas_comerciais_venda',
        'SELECT * FROM aprovacoes_comerciais_venda',
        'SELECT * FROM justificativas_fila_comercial',
        "UPDATE vendas SET estado='EXPIRADA'",
        'DELETE FROM chaves_vendas',
        'SELECT * FROM eventos_auditoria',
      ]) {
        await expect(client.query(sql)).rejects.toMatchObject({
          code: '42501',
        });
      }
      await database.filial.update({
        where: { id: f.filialId },
        data: { ativa: false },
      });
      expect(await validar(f.empresaId, f.filialId)).toBe(false);
      await database.filial.update({
        where: { id: f.filialId },
        data: { ativa: true },
      });
      await database.empresa.update({
        where: { id: f.empresaId },
        data: { status: 'BLOQUEADA' },
      });
      expect(await validar(f.empresaId, f.filialId)).toBe(false);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await tecnico.end();
    }
  });

  it('exige FORCE RLS, restringe custo e impede inclusão sem reserva pelo runtime', async () => {
    const f = await loja();
    const tabelas = [
      'vendas',
      'clientes',
      'itens_venda',
      'itens_venda_unidades',
      'custos_itens_venda',
      'chaves_vendas',
      'reservas_venda',
      'politicas_reserva',
      'politicas_comerciais_venda',
      'aprovacoes_comerciais_venda',
      'pagamentos_venda',
      'caixa_movimentos',
      'chaves_caixa',
      'movimentos_estoque',
    ];
    const meta = await runtime.query(
      `SELECT relname FROM pg_class WHERE relname=ANY($1)
      AND relrowsecurity AND relforcerowsecurity AND NOT has_table_privilege(current_user,oid,'DELETE')`,
      [tabelas],
    );
    expect(meta.rowCount).toBe(tabelas.length);
    const indices = await runtime.query(
      "SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='vendas'",
    );
    expect(indices.rows.map((row) => row.indexname)).toEqual(
      expect.arrayContaining([
        'vendas_empresa_id_filial_id_estado_criada_em_id_idx',
        'vendas_empresa_id_filial_id_vendedor_id_criada_em_id_idx',
      ]),
    );
    const constraints = await runtime.query(
      `SELECT conname FROM pg_constraint WHERE contype='c'
        AND conrelid IN ('public.vendas'::regclass,'public.chaves_vendas'::regclass)`,
    );
    expect(constraints.rows.map((row) => row.conname)).toEqual(
      expect.arrayContaining([
        'vendas_estado_concluida_em_chk',
        'chaves_vendas_acao_chk',
      ]),
    );
    const custo = await runtime.query(
      "SELECT qual FROM pg_policies WHERE tablename='custos_itens_venda' AND policyname='leitura'",
    );
    expect(custo.rows[0].qual).toContain('ADMINISTRADOR');
    expect(
      (
        await runtime.query(
          "SELECT current_user, current_setting('server_version_num')::int / 10000 AS versao",
        )
      ).rows[0],
    ).toEqual({ current_user: 'korus_runtime', versao: 18 });
    const gravar =
      await runtime.query(`SELECT has_table_privilege(current_user,'itens_venda','INSERT') AS itens,
      has_table_privilege(current_user,'custos_itens_venda','INSERT') AS custo,
      has_function_privilege(current_user,'korus_validar_venda_expiracao(uuid,uuid,uuid)','EXECUTE') AS tecnico,
      has_function_privilege(current_user,'korus_expirar_proxima_venda()','EXECUTE') AS processar`);
    expect(gravar.rows[0]).toEqual({
      itens: false,
      custo: false,
      tecnico: false,
      processar: false,
    });
    await withRuntimeContext(
      f.empresaId,
      f.filialId,
      f.op.user.id,
      async (c) => {
        expect(
          (await c.query('SELECT * FROM custos_itens_venda')).rowCount,
        ).toBe(0);
      },
      'OPERACIONAL',
    );
  });

  it('replay reconstitui o resultado original pelo snapshot do comando, mesmo após mudanças posteriores', async () => {
    const f = await loja();
    const inicio = f.iniciar();
    const criada = await post(f.op.headers, f.vendas, inicio);
    expect(criada.statusCode, criada.body).toBe(201);
    const id: string = criada.json().venda.id;
    const corpo = {
      cpf: '529.982.247-25',
      versaoEsperada: 1,
      chaveIdempotencia: randomUUID(),
    };
    const primeiro = await f.vincular(id, corpo);
    expect(primeiro.statusCode, primeiro.body).toBe(200);
    expect(primeiro.json().venda).toMatchObject({
      estado: 'EM_ANDAMENTO',
      versao: 2,
      expiraEm: null,
    });
    // Simula, somente no banco descartável, o prazo que a #85 fixará na reserva.
    const prazo = '2030-01-01T12:00:00.000Z';
    await pool.query('UPDATE vendas SET expira_em=$1 WHERE id=$2', [prazo, id]);
    const replay = await f.vincular(id, corpo);
    expect(replay.json()).toEqual({
      venda: primeiro.json().venda,
      repetida: true,
    });
    const segundo = await f.vincular(id, {
      cpf: '12345678909',
      versaoEsperada: 2,
      chaveIdempotencia: randomUUID(),
    });
    expect(segundo.statusCode, segundo.body).toBe(200);
    expect(segundo.json().venda).toMatchObject({ versao: 3, expiraEm: prazo });
    await pool.query("UPDATE vendas SET estado='CANCELADA' WHERE id=$1", [id]);
    expect((await f.vincular(id, corpo)).json().venda).toEqual(
      primeiro.json().venda,
    );
    expect((await post(f.op.headers, f.vendas, inicio)).json().venda).toEqual(
      criada.json().venda,
    );
    const snapshots = await pool.query(
      `SELECT acao, estado::text, versao, expira_em FROM chaves_vendas
        WHERE venda_id=$1 ORDER BY versao`,
      [id],
    );
    expect(snapshots.rows).toEqual([
      {
        acao: 'INICIAR_VENDA',
        estado: 'EM_ANDAMENTO',
        versao: 1,
        expira_em: null,
      },
      {
        acao: 'VINCULAR_CLIENTE',
        estado: 'EM_ANDAMENTO',
        versao: 2,
        expira_em: null,
      },
      {
        acao: 'VINCULAR_CLIENTE',
        estado: 'EM_ANDAMENTO',
        versao: 3,
        expira_em: new Date(prazo),
      },
    ]);
    expect(
      await database.eventoAuditoria.count({ where: { entidadeId: id } }),
    ).toBe(3);
    const colunas = await pool.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema='public' AND table_name='chaves_vendas'`,
    );
    expect(
      colunas.rows.map((row) => row.column_name as string).join(','),
    ).not.toMatch(/cpf|nome|telefone|imei/);
  });

  it('completa apenas nome e telefone nulos, sem sobrescrever nem apagar, inclusive sob concorrência', async () => {
    const f = await loja();
    const outra = await loja();
    const nova = async () =>
      (await post(f.op.headers, f.vendas, f.iniciar())).json().venda
        .id as string;
    const vincular = (id: string, extra: Record<string, unknown> = {}) =>
      f.vincular(id, {
        cpf: '529.982.247-25',
        versaoEsperada: 1,
        chaveIdempotencia: randomUUID(),
        ...extra,
      });
    const cadastro = () =>
      database.cliente.findFirstOrThrow({ where: { empresaId: f.empresaId } });
    expect((await vincular(await nova())).statusCode).toBe(200);
    expect(await cadastro()).toMatchObject({ nome: null, telefone: null });

    const [a, b] = [await nova(), await nova()];
    const corrida = await Promise.all([
      vincular(a, { nome: 'Maria' }),
      vincular(b, { nome: 'Joana' }),
    ]);
    expect(
      corrida.map((r) => r.statusCode),
      corrida[0].body,
    ).toEqual([200, 200]);
    const vencedor = (await cadastro()).nome;
    expect(['Maria', 'Joana']).toContain(vencedor);

    expect(
      (
        await vincular(await nova(), {
          nome: 'Outra',
          telefone: '(11) 91234-5678',
        })
      ).statusCode,
    ).toBe(200);
    expect(await cadastro()).toMatchObject({
      nome: vencedor,
      telefone: '11912345678',
    });
    expect(
      (await vincular(await nova(), { telefone: '11999998888' })).statusCode,
    ).toBe(200);
    expect((await vincular(await nova())).statusCode).toBe(200);
    expect(await cadastro()).toMatchObject({
      nome: vencedor,
      telefone: '11912345678',
      cpf: '52998224725',
    });
    expect(await database.cliente.count()).toBe(1);

    const eventos = await database.eventoAuditoria.findMany({
      where: { acao: 'VINCULAR_CLIENTE', empresaId: f.empresaId },
    });
    expect(eventos).toHaveLength(6);
    const depois = eventos.map((e) => e.depois as Record<string, unknown>);
    const contar = (campo: string) => depois.filter((d) => d[campo]).length;
    expect([
      contar('clienteCriado'),
      contar('nomeAlterado'),
      contar('telefoneAlterado'),
    ]).toEqual([1, 1, 1]);
    expect(JSON.stringify(eventos)).not.toMatch(
      /52998224725|Maria|Joana|Outra|11912345678|11999998888/,
    );

    const runtimeSql = (sql: string, empresa = f) =>
      withRuntimeContext(
        empresa.empresaId,
        empresa.filialId,
        empresa.admin.user.id,
        (c) => c.query(sql),
      );
    await expect(
      runtimeSql("UPDATE clientes SET nome='Sobrescrito'"),
    ).rejects.toMatchObject({
      code: '23514',
    });
    for (const sql of [
      "UPDATE clientes SET cpf='12345678909'",
      'UPDATE clientes SET empresa_id=empresa_id',
      'DELETE FROM clientes',
    ]) {
      await expect(runtimeSql(sql)).rejects.toMatchObject({ code: '42501' });
    }
    expect(
      (await runtimeSql('UPDATE clientes SET nome=nome', outra)).rowCount,
    ).toBe(0);
    expect((await runtimeSql('UPDATE clientes SET nome=nome')).rowCount).toBe(
      1,
    );
  });

  it('nega escrita runtime sem contexto ou com contexto vazio por RLS, sem erro interno de conversão', async () => {
    const f = await loja();
    const id = (await post(f.op.headers, f.vendas, f.iniciar())).json().venda
      .id as string;
    const tentativas: [string, unknown[]][] = [
      [
        'INSERT INTO vendas(id,empresa_id,filial_id,vendedor_id,caixa_id) VALUES (gen_random_uuid(),$1,$2,$3,$4)',
        [f.empresaId, f.filialId, f.op.user.id, f.caixaId],
      ],
      [
        `INSERT INTO chaves_vendas(empresa_id,filial_id,chave_idempotencia,ator_usuario_id,hash_conteudo,acao,venda_id,estado,versao)
          VALUES ($1,$2,gen_random_uuid(),$3,repeat('a',64),'INICIAR_VENDA',$4,'EM_ANDAMENTO',1)`,
        [f.empresaId, f.filialId, f.op.user.id, id],
      ],
      [
        "INSERT INTO clientes(id,empresa_id,cpf) VALUES (gen_random_uuid(),$1,'12345678909')",
        [f.empresaId],
      ],
    ];
    const isolado = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      max: 1,
    });
    try {
      for (const contexto of ['ausente', 'vazio']) {
        const client = await isolado.connect();
        try {
          for (const [sql, params] of tentativas) {
            await client.query('BEGIN');
            if (contexto === 'vazio')
              await client.query(`SELECT set_config('app.current_usuario_id','',true),
                set_config('app.current_perfil','',true), set_config('app.current_empresa_id','',true),
                set_config('app.current_filial_id','',true), set_config('app.current_access','',true)`);
            await expect(client.query(sql, params)).rejects.toMatchObject({
              code: '42501',
            });
            await client.query('ROLLBACK');
          }
          await client.query('BEGIN');
          const update = await client.query(
            'UPDATE vendas SET versao=versao+1 WHERE id=$1',
            [id],
          );
          expect(update.rowCount).toBe(0);
          await client.query('ROLLBACK');
        } finally {
          client.release();
        }
      }
    } finally {
      await isolado.end();
    }
    expect(await database.venda.count()).toBe(1);
  });

  it('envia Cache-Control no-store também nas respostas de erro das rotas de vendas', async () => {
    const f = await loja();
    const superAdmin = await session('SUPER_ADMIN', null);
    const respostas = [
      await requisitar({ method: 'GET', url: f.vendas }),
      await f.get(f.vendas, superAdmin.headers),
      await f.get(f.vendas + '?cpf=52998224725'),
      await f.get(f.vendas + '/' + randomUUID()),
      await post(f.op.headers, f.vendas, {
        caixaId: randomUUID(),
        chaveIdempotencia: randomUUID(),
      }),
      await requisitar({
        method: 'POST',
        url: f.vendas + '/clientes/busca',
        headers: { cookie: f.op.headers.cookie },
        payload: { cpf: '52998224725' },
      }),
    ];
    expect(respostas.map((r) => r.statusCode)).toEqual([
      401, 403, 400, 404, 409, 403,
    ]);
    for (const resposta of respostas) {
      expect(resposta.headers['cache-control']).toBe('no-store');
      expect(resposta.body).not.toContain('52998224725');
    }
  });
});
