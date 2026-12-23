import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { limparBancoDePersistencia } from './limpeza-persistencia.fixture.js';
import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';

const origin = 'http://localhost:3000';
const endereco = {
  cep: '01310-100',
  logradouro: 'Avenida Paulista',
  numero: '12A',
  bairro: 'Bela Vista',
  cidade: 'São Paulo',
  uf: 'SP',
};

describe('Clientes HTTP com PostgreSQL', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let banco: PrismaClient;
  let senhaHash: string;

  beforeAll(async () => {
    if (
      !process.env.TEST_DATABASE_URL ||
      !process.env.TEST_MIGRATION_DATABASE_URL
    )
      throw new Error('Banco descartável obrigatório.');
    pool = new Pool({
      connectionString: process.env.TEST_MIGRATION_DATABASE_URL,
    });
    banco = new PrismaClient({ adapter: new PrismaPg(pool) });
    senhaHash = await criarHashDeSenha('senha-de-teste');
    const config = new AuthConfig({ AUTH_TRUSTED_ORIGINS: origin });
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: process.env.TEST_DATABASE_URL })
      .overrideProvider(AuthConfig)
      .useValue(config)
      .compile();
    app = modulo.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureAuthHttp(app, config);
    await app.init();
  });

  beforeEach(() =>
    prepararSemEntregaConcorrente(app, () => limparBancoDePersistencia(banco)),
  );

  afterAll(async () => {
    await app?.close();
    await banco?.$disconnect();
    await pool?.end();
  });

  async function empresa() {
    const cadastro = cadastroPersistidoParaTeste();
    return banco.empresa.create({
      data: {
        ...cadastro,
        filiais: {
          create: {
            cnpj: cadastro.cnpj,
            nome: 'Centro',
            endereco: 'Rua de teste',
            contato: 'Loja',
          },
        },
      },
      include: { filiais: true },
    });
  }

  async function sessao(
    perfil: UsuarioPerfil,
    empresaId: string,
    filialId: string | null = null,
  ) {
    const email = `${randomUUID()}@test`;
    await banco.usuario.create({
      data: {
        nome: 'Usuário de teste',
        email,
        perfil,
        empresaId,
        filialId,
        estado: 'ATIVA',
        habilitada: true,
        credencial: { create: { senhaHash } },
      },
    });
    const resposta = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email, senha: 'senha-de-teste' },
    });
    expect(resposta.statusCode).toBe(200);
    const cookie = resposta.cookies.find(
      (item) => item.name === 'korus_session',
    );
    if (!cookie) throw new Error('Sessão obrigatória.');
    return { origin, cookie: `korus_session=${cookie.value}` };
  }

  it('cadastra e localiza o mesmo cliente, com bairro e sem cache', async () => {
    const e = await empresa();
    const filial = e.filiais[0];
    const headers = await sessao('OPERACIONAL', e.id, filial.id);
    const base = `/empresas/${e.id}/filiais/${filial.id}/clientes`;
    const criado = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: {
        documento: '529.982.247-25',
        nome: 'Cliente de teste',
        endereco,
      },
    });
    expect(criado.statusCode).toBe(201);
    const id = criado.json().id;
    const busca = await app.inject({
      method: 'POST',
      url: `${base}/busca`,
      headers,
      payload: { documento: '52998224725' },
    });
    expect(busca.statusCode).toBe(200);
    expect(busca.headers['cache-control']).toBe('no-store');
    expect(busca.json()).toMatchObject({
      cliente: { id, cpf: '52998224725', endereco: { bairro: 'Bela Vista' } },
    });
  });
  it('grava uma edição cadastral e rejeita a segunda tentativa com a versão anterior', async () => {
    const e = await empresa();
    const filial = e.filiais[0];
    const headers = await sessao('ADMINISTRADOR', e.id);
    const base = `/empresas/${e.id}/filiais/${filial.id}/clientes`;
    const criado = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: { documento: '52998224725', nome: 'Nome inicial', endereco },
    });
    expect(criado.statusCode).toBe(201);
    const { id, versao } = criado.json();
    const editar = (nome: string) =>
      app.inject({
        method: 'PATCH',
        url: `${base}/${id}`,
        headers,
        payload: { versaoEsperada: versao, nome, endereco: null },
      });
    const nova = await editar('Nome corrigido');
    expect(nova.statusCode).toBe(200);
    expect(nova.json()).toMatchObject({
      id,
      versao: versao + 1,
      nome: 'Nome corrigido',
      endereco: null,
    });
    expect((await editar('Edição desatualizada')).statusCode).toBe(409);
  });

  it('pesquisa e pagina no consolidado do Administrador sem misturar empresas', async () => {
    const [a, b] = [await empresa(), await empresa()];
    const headersA = await sessao('ADMINISTRADOR', a.id);
    const headersB = await sessao('OPERACIONAL', b.id, b.filiais[0].id);
    const base = (e: typeof a) =>
      `/empresas/${e.id}/filiais/${e.filiais[0].id}/clientes`;
    const documento = '00.000.000/e08g-12';
    const criar = (e: typeof a, headers: typeof headersA, nome: string) =>
      app.inject({
        method: 'POST',
        url: base(e),
        headers,
        payload: { documento, nome },
      });
    const [primeiro, duplicado] = await Promise.all([
      criar(a, headersA, 'Loja Alfa'),
      criar(a, headersA, 'Loja Alfa'),
    ]);
    expect(
      [primeiro.statusCode, duplicado.statusCode].sort((a, b) => a - b),
    ).toEqual([201, 409]);
    const clienteA = (
      primeiro.statusCode === 201 ? primeiro : duplicado
    ).json();
    const segundo = await criar(b, headersB, 'Loja Beta');
    expect(segundo.statusCode).toBe(201);
    const consolidado = `/empresas/${a.id}/clientes`;
    const { itens, total } = (
      await app.inject({
        method: 'GET',
        url: consolidado + '?busca=alfa&limite=1',
        headers: headersA,
      })
    ).json();
    expect(total).toBe(1);
    expect(itens).toEqual([
      {
        id: clienteA.id,
        cpf: null,
        cnpj: '00000000E08G12',
        nome: 'Loja Alfa',
        bairro: null,
      },
    ]);
    const leitura = await app.inject({
      method: 'POST',
      url: consolidado + '/busca',
      headers: headersA,
      payload: { documento },
    });
    expect(leitura.statusCode, leitura.body).toBe(200);
    expect(leitura.json()).toMatchObject({ cliente: { id: clienteA.id } });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: base(b) + '/' + clienteA.id,
          headers: headersB,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/empresas/${b.id}/clientes`,
          headers: headersB,
        })
      ).statusCode,
    ).toBe(403);
    const selecao = await app.inject({
      method: 'POST',
      url: base(a) + '/selecao',
      headers: headersA,
      payload: { documento },
    });
    expect(selecao.json()).toEqual({
      cliente: {
        id: clienteA.id,
        nome: 'Loja Alfa',
        documento: '**.***.***/****-12',
      },
    });
  });

  it('mantém os dados no rollback da auditoria e omite PII ao registrar a edição', async () => {
    const e = await empresa();
    const headers = await sessao('ADMINISTRADOR', e.id);
    const base = `/empresas/${e.id}/filiais/${e.filiais[0].id}/clientes`;
    const documento = '52998224725';
    const criado = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: {
        documento,
        nome: 'Nome original',
        telefone: '11912345678',
        endereco,
      },
    });
    expect(criado.statusCode).toBe(201);
    const { id, versao } = criado.json();
    const editar = () =>
      app.inject({
        method: 'PATCH',
        url: base + '/' + id,
        headers,
        payload: {
          versaoEsperada: versao,
          nome: 'Nome alterado',
          endereco: null,
          telefone: null,
        },
      });
    await banco.$executeRaw`CREATE FUNCTION public.teste_cliente_falha_auditoria()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Falha sintética de auditoria'; END $$`;
    try {
      await banco.$executeRaw`CREATE TRIGGER teste_cliente_falha_auditoria
        BEFORE INSERT ON public.eventos_auditoria FOR EACH ROW
        WHEN (NEW.acao = 'EDITAR_CLIENTE') EXECUTE FUNCTION public.teste_cliente_falha_auditoria()`;
      expect((await editar()).statusCode).toBe(500);
      const original = await app.inject({
        method: 'GET',
        url: base + '/' + id,
        headers,
      });
      expect(original.json()).toMatchObject({
        nome: 'Nome original',
        versao,
        endereco: { bairro: 'Bela Vista' },
      });
    } finally {
      await banco.$executeRaw`DROP TRIGGER IF EXISTS teste_cliente_falha_auditoria ON public.eventos_auditoria`;
      await banco.$executeRaw`DROP FUNCTION public.teste_cliente_falha_auditoria()`;
    }
    expect((await editar()).statusCode).toBe(200);
    const auditoria = await banco.eventoAuditoria.findMany({
      where: { entidadeId: id },
    });
    expect(auditoria).toHaveLength(2);
    expect(auditoria).toContainEqual(
      expect.objectContaining({
        acao: 'EDITAR_CLIENTE',
        depois: { camposAlterados: ['nome', 'telefone', 'endereco'] },
      }),
    );
    expect(JSON.stringify(auditoria)).not.toMatch(
      /52998224725|11912345678|Nome alterado|Avenida Paulista/,
    );
  });

  it('preserva o 403 modular e exige Origin na busca', async () => {
    const e = await empresa();
    const filialId = e.filiais[0].id;
    await banco.empresaModulo.update({
      where: { empresaId_codigo: { empresaId: e.id, codigo: 'CLIENTES' } },
      data: { habilitado: false },
    });
    const headers = await sessao('OPERACIONAL', e.id, filialId);
    const url = `/empresas/${e.id}/filiais/${filialId}/clientes/busca`;
    const payload = { documento: '52998224725' };
    const bloqueada = await app.inject({
      method: 'POST',
      url,
      headers,
      payload,
    });
    expect(bloqueada.statusCode).toBe(403);
    expect(bloqueada.json()).toMatchObject({ code: 'MODULE_DISABLED' });
    const origemNegada = await app.inject({
      method: 'POST',
      url,
      headers: { ...headers, origin: 'http://outra-origem.test' },
      payload,
    });
    expect(origemNegada.statusCode).toBe(403);
  });
});
