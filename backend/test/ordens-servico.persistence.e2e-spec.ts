import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import {
  PrismaClient,
  type UsuarioPerfil,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { AuthConfig } from '../src/auth/auth.config.js';
import { configureAuthHttp } from '../src/auth/auth-http.js';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';
import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';

const origin = 'http://localhost:3000';
const CPF = '529.982.247-25';
const IMEI = '490154203237518';

describe('ordens-servico HTTP/PostgreSQL', () => {
  let app: NestFastifyApplication;
  let database: PrismaClient;
  let pool: Pool;
  let runtime: Pool;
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

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.importacoes_produtos, public.ordens_servico_identificadores, public.ordens_servico_checklist_itens, public.ordens_servico_custodia_eventos, public.ordens_servico_proposta_itens, public.ordens_servico_propostas, public.ordens_servico_recibo_eventos, public.chaves_os, public.ordens_servico, public.reconciliacoes_estoque, public.chaves_estoque, public.movimentos_locais, public.saldos_locais, public.locais_estoque, public.recuperacoes_senha, public.convites_administrador, public.convite_limites, public.eventos_auditoria, public.eventos_autenticacao, public.sessoes,
      public.usuario_filial_historico, public.usuario_credenciais, public.usuarios, public.identificadores_imei, public.unidades_fisicas, public.movimentos_estoque, public.saldos_estoque, public.produtos, public.filiais, public.categorias, public.empresas`;
  });

  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
    await pool?.end();
    await runtime?.end();
  });

  async function tenant() {
    return database.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: cadastroPersistidoParaTeste(),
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
        data: { empresaId: empresa.id, nome: 'Aparelhos' },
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
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin },
      payload: { email: user.email, senha: 'senha-de-teste' },
    });
    expect(response.statusCode).toBe(200);
    const cookie = response.cookies.find((c) => c.name === 'korus_session');
    if (!cookie) throw new Error('Cookie obrigatório.');
    return {
      user,
      headers: { origin, cookie: `korus_session=${cookie.value}` },
    };
  }

  function url(empresaId: string, filialId: string) {
    return `/empresas/${empresaId}/filiais/${filialId}/ordens-servico`;
  }

  function recepcao(extra: Record<string, unknown> = {}) {
    return {
      chaveIdempotencia: randomUUID(),
      cliente: { cpf: CPF, nome: 'João da Silva', telefone: '(11) 98888-7777' },
      aparelho: {
        marca: 'Samsung',
        modelo: 'Galaxy A15',
        identificadores: [{ tipo: 'IMEI', valor: IMEI }],
      },
      defeitoRelatado: 'Tela trincada',
      checklist: [{ item: 'Tela', condicao: 'Trincada' }],
      ...extra,
    };
  }

  function orcamento(extra: Record<string, unknown> = {}) {
    return {
      chaveIdempotencia: randomUUID(),
      tipo: 'ORCAMENTO',
      diagnostico: 'Tela trincada; substituição recomendada.',
      itens: [
        { descricao: 'Tela original', quantidade: 1, valorUnitario: '299.90' },
        { descricao: 'Mão de obra', quantidade: 2, valorUnitario: '49.90' },
      ],
      ...extra,
    };
  }

  async function post(
    headers: Record<string, string>,
    target: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({ method: 'POST', url: target, headers, payload });
  }

  it('recebe OS na filial ativa com custódia, recibo e auditoria mascarada', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const resposta = await post(admin.headers, target, recepcao());
    expect(resposta.statusCode, resposta.body).toBe(201);
    const corpo = resposta.json();
    expect(corpo.repetido).toBe(false);
    expect(corpo.ordemServico).toMatchObject({
      situacao: 'RECEBIDA',
      cliente: { cpf: '52998224725', nome: 'João da Silva' },
      defeitoRelatado: 'Tela trincada',
    });
    expect(corpo.ordemServico.custodia).toEqual([
      { tipo: 'RECEBIMENTO_FILIAL', observacao: null, ocorridoEm: expect.any(String) },
    ]);
    expect(corpo.ordemServico.recibo.versao).toBe(1);
    expect(corpo.ordemServico.recibo.conteudo.situacao).toBe('RECEBIDA');
    expect(corpo.ordemServico.chaveIdempotencia).toBeUndefined();
    expect(corpo.ordemServico.hashConteudo).toBeUndefined();

    expect(await database.ordemServico.count()).toBe(1);
    expect(await database.ordemServicoChecklistItem.count()).toBe(1);
    expect(await database.ordemServicoIdentificador.count()).toBe(1);
    expect(await database.ordemServicoCustodiaEvento.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(await database.chaveOs.count()).toBe(1);

    const eventos = await database.eventoAuditoria.findMany({
      where: { acao: 'ABRIR_OS_RECEPCAO' },
    });
    expect(eventos).toHaveLength(1);
    const depois = eventos[0].depois as {
      cliente: { cpf: string; nome: string; telefone: string };
      aparelho: { identificadores: Array<{ tipo: string; valor: string }> };
    };
    expect(depois.cliente.cpf).toBe('529******25');
    expect(depois.cliente.telefone).toBe('11*******77');
    expect(depois.cliente.nome).toBe('João da Silva');
    expect(depois.aparelho.identificadores[0]).toEqual({
      tipo: 'IMEI',
      valor: '***********7518',
    });
  });

  it('rejeita campos obrigatórios e inválidos com 400', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const invalidos = [
      recepcao({ cliente: { cpf: '529.982.247-26' } }),
      recepcao({ cliente: { cpf: CPF, nome: 'Ana', telefone: '123' } }),
      recepcao({ defeitoRelatado: '  ' }),
      recepcao({ checklist: [] }),
      recepcao({
        aparelho: { marca: '', modelo: '', identificadores: [] },
      }),
      recepcao({
        aparelho: {
          marca: undefined,
          identificadores: [{ tipo: 'IMEI', valor: '123456789012345' }],
        },
      }),
      { ...recepcao(), observacaoGeral: 'x' },
    ];
    for (const payload of invalidos) {
      const resposta = await post(admin.headers, target, payload);
      expect(resposta.statusCode, resposta.body).toBe(400);
      expect(resposta.json().code).toBe('VALIDATION');
    }
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('recusa OS em filial de outra empresa e Super Admin', async () => {
    const empresaA = await tenant();
    const empresaB = await tenant();
    const adminA = await session('ADMINISTRADOR', empresaA.empresa.id);

    const cruzada = await post(
      adminA.headers,
      url(empresaB.empresa.id, empresaB.filiais[0].id),
      recepcao(),
    );
    expect(cruzada.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(0);

    const superAdmin = await session('SUPER_ADMIN', null);
    const superResposta = await post(
      superAdmin.headers,
      url(empresaA.empresa.id, empresaA.filiais[0].id),
      recepcao(),
    );
    expect(superResposta.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('recusa OS em filial inativa', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const resposta = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[2].id),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(403);
    expect(await database.ordemServico.count()).toBe(0);
  });

  it('replay idempotente não duplica OS, custódia, recibo ou auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const comando = recepcao();

    const primeira = await post(admin.headers, target, comando);
    expect(primeira.statusCode).toBe(201);
    expect(primeira.json().repetido).toBe(false);

    const repetida = await post(admin.headers, target, comando);
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json().repetido).toBe(true);
    expect(repetida.json().ordemServico.id).toBe(
      primeira.json().ordemServico.id,
    );

    expect(await database.ordemServico.count()).toBe(1);
    expect(await database.ordemServicoCustodiaEvento.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(1);
    expect(await database.chaveOs.count()).toBe(1);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'ABRIR_OS_RECEPCAO' },
      }),
    ).toBe(1);
  });

  it('rejeita chave reutilizada com conteúdo incompatível, inclusive CPF fora do hash', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const comando = recepcao();

    const primeira = await post(admin.headers, target, comando);
    expect(primeira.statusCode).toBe(201);

    const cpfDiferente = await post(admin.headers, target, {
      ...comando,
      cliente: { ...comando.cliente, cpf: '111.444.777-35' },
    });
    expect(cpfDiferente.statusCode, cpfDiferente.body).toBe(409);
    expect(cpfDiferente.json().code).toBe('CONFLICT');

    const defeitoDiferente = await post(admin.headers, target, {
      ...comando,
      defeitoRelatado: 'Não liga',
    });
    expect(defeitoDiferente.statusCode).toBe(409);

    expect(await database.ordemServico.count()).toBe(1);
  });

  it('rejeita a mesma chave entre recepção e publicação de proposta com 409 de domínio', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const chaveCompartilhada = randomUUID();

    const criada = await post(
      admin.headers,
      target,
      recepcao({ chaveIdempotencia: chaveCompartilhada }),
    );
    expect(criada.statusCode).toBe(201);
    const osId = criada.json().ordemServico.id;

    const proposta = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento({ chaveIdempotencia: chaveCompartilhada }),
    );
    expect(proposta.statusCode, proposta.body).toBe(409);
    expect(proposta.json().code).toBe('CONFLICT');

    expect(await database.ordemServicoProposta.count()).toBe(0);
    expect(await database.ordemServico.count()).toBe(1);
    expect(await database.chaveOs.count()).toBe(1);
  });

  it('publica proposta v1: transição, itens, total calculado, recibo v2 e auditoria', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id;

    const comando = orcamento();
    const resposta = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      comando,
    );
    expect(resposta.statusCode, resposta.body).toBe(201);
    const corpo = resposta.json();
    expect(corpo.repetido).toBe(false);
    expect(corpo.ordemServicoSituacao).toBe('AGUARDANDO_DECISAO');
    expect(corpo.proposta).toMatchObject({
      numeroVersao: 1,
      situacao: 'AGUARDANDO_DECISAO',
      tipo: 'ORCAMENTO',
      valorTotal: '399.70',
    });

    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoPropostaItem.count()).toBe(2);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    const os = await database.ordemServico.findUniqueOrThrow({
      where: { id: osId },
    });
    expect(os.situacao).toBe('AGUARDANDO_DECISAO');

    const recibo = await database.ordemServicoReciboEvento.findUniqueOrThrow({
      where: { osId_versao: { osId, versao: 2 } },
    });
    const conteudo = recibo.conteudo as { proposta: { valorTotal: string } };
    expect(conteudo.proposta.valorTotal).toBe('399.70');

    const eventos = await database.eventoAuditoria.findMany({
      where: { acao: 'PUBLICAR_PROPOSTA_OS' },
    });
    expect(eventos).toHaveLength(1);

    const repetida = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      comando,
    );
    expect(repetida.statusCode).toBe(201);
    expect(repetida.json().repetido).toBe(true);
    expect(await database.ordemServicoProposta.count()).toBe(1);
    expect(await database.ordemServicoReciboEvento.count()).toBe(2);
    expect(
      await database.eventoAuditoria.count({
        where: { acao: 'PUBLICAR_PROPOSTA_OS' },
      }),
    ).toBe(1);
  });

  it('aceita preço acordado sem itens e rejeita segunda proposta', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    const criada = await post(admin.headers, target, recepcao());
    const osId = criada.json().ordemServico.id;

    const termo = await post(admin.headers, `${target}/${osId}/propostas`, {
      chaveIdempotencia: randomUUID(),
      tipo: 'PRECO_ACORDADO',
      diagnostico: 'Troca de tela com preço previamente acordado.',
      valorTotal: '399.70',
      condicoesGarantia: '90 dias a partir da retirada.',
    });
    expect(termo.statusCode, termo.body).toBe(201);
    expect(termo.json().proposta).toMatchObject({
      tipo: 'PRECO_ACORDADO',
      itens: [],
      valorTotal: '399.70',
    });

    const segunda = await post(
      admin.headers,
      `${target}/${osId}/propostas`,
      orcamento(),
    );
    expect(segunda.statusCode).toBe(409);
    expect(segunda.json().code).toBe('CONFLICT');
  });

  it('rejeita proposta para OS inexistente com 404', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);
    const resposta = await post(
      admin.headers,
      `${target}/${randomUUID()}/propostas`,
      orcamento(),
    );
    expect(resposta.statusCode).toBe(404);
    expect(resposta.json().code).toBe('NOT_FOUND');
  });

  it('custódia não altera saldos de estoque', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const produto = await database.produto.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        categoriaId: dados.categoria.id,
        nome: 'Tela original',
        controleEstoque: 'QUANTIDADE',
        precoVenda: '299.90',
      },
    });
    await database.saldoEstoque.create({
      data: {
        empresaId: dados.empresa.id,
        filialId: dados.filiais[0].id,
        produtoId: produto.id,
        classificacao: 'PROPRIO_LOJA',
        quantidadeDisponivel: 7,
      },
    });

    const resposta = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(201);

    const saldo = await database.saldoEstoque.findUniqueOrThrow({
      where: {
        empresaId_filialId_produtoId_classificacao: {
          empresaId: dados.empresa.id,
          filialId: dados.filiais[0].id,
          produtoId: produto.id,
          classificacao: 'PROPRIO_LOJA',
        },
      },
    });
    expect(saldo.quantidadeDisponivel).toBe(7);
    expect(await database.movimentoEstoque.count()).toBe(0);
  });

  it('falha de auditoria reverte OS, custódia, recibo e chave', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    await pool.query(
      `CREATE FUNCTION public.test_os_audit_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de auditoria de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_os_audit_failure AFTER INSERT ON public.eventos_auditoria DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_os_audit_failure()`,
    );

    try {
      const falha = await post(admin.headers, target, recepcao());
      expect(falha.statusCode).toBe(500);
      expect(falha.body).not.toContain('falha de auditoria de teste');

      expect(await database.ordemServico.count()).toBe(0);
      expect(await database.ordemServicoCustodiaEvento.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(0);
      expect(await database.chaveOs.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'ABRIR_OS_RECEPCAO' },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_os_audit_failure ON public.eventos_auditoria',
      );
      await pool.query('DROP FUNCTION public.test_os_audit_failure()');
    }

    const retry = await post(admin.headers, target, recepcao());
    expect(retry.statusCode).toBe(201);
    expect(await database.ordemServico.count()).toBe(1);
  });

  it('falha ao registrar o recibo reverte a recepção inteira', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const target = url(dados.empresa.id, dados.filiais[0].id);

    await pool.query(
      `CREATE FUNCTION public.test_os_recibo_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de recibo de teste'; END $$`,
    );
    await pool.query(
      `CREATE CONSTRAINT TRIGGER test_os_recibo_failure AFTER INSERT ON public.ordens_servico_recibo_eventos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.test_os_recibo_failure()`,
    );

    try {
      const falha = await post(admin.headers, target, recepcao());
      expect(falha.statusCode).toBe(500);
      expect(falha.body).not.toContain('falha de recibo de teste');

      expect(await database.ordemServico.count()).toBe(0);
      expect(await database.ordemServicoCustodiaEvento.count()).toBe(0);
      expect(await database.ordemServicoReciboEvento.count()).toBe(0);
      expect(await database.chaveOs.count()).toBe(0);
      expect(
        await database.eventoAuditoria.count({
          where: { acao: 'ABRIR_OS_RECEPCAO' },
        }),
      ).toBe(0);
    } finally {
      await pool.query(
        'DROP TRIGGER test_os_recibo_failure ON public.ordens_servico_recibo_eventos',
      );
      await pool.query('DROP FUNCTION public.test_os_recibo_failure()');
    }
  });

  it('RLS: runtime sem contexto não lê nem insere OS', async () => {
    const dados = await tenant();
    const admin = await session('ADMINISTRADOR', dados.empresa.id);
    const resposta = await post(
      admin.headers,
      url(dados.empresa.id, dados.filiais[0].id),
      recepcao(),
    );
    expect(resposta.statusCode).toBe(201);

    const leitura = await runtime.query<{ total: string }>(
      'SELECT COUNT(*)::text AS total FROM public.ordens_servico',
    );
    expect(leitura.rows[0].total).toBe('0');

    const tentativa = runtime.query(
      `INSERT INTO public.ordens_servico (id, empresa_id, filial_id, situacao, cpf, nome, telefone, defeito_relatado, chave_idempotencia, hash_conteudo, aberta_por)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'RECEBIDA', '52998224725', 'Cliente', '11988887777', 'Defeito', gen_random_uuid(), repeat('a', 64), $3::uuid)`,
      [dados.empresa.id, dados.filiais[0].id, admin.user.id],
    );
    await expect(tentativa).rejects.toThrow(/row-level security|permission denied/);

    const privilegios = runtime.query(
      `SELECT has_table_privilege('korus_runtime', 'public.ordens_servico', 'DELETE') AS pode_apagar`,
    );
    await expect(privilegios).resolves.toMatchObject({
      rows: [{ pode_apagar: false }],
    });
  });
});
