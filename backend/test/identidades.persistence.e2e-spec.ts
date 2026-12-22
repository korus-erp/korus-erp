import { cadastroPersistidoParaTeste } from './empresa-cadastro.fixture.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { Pool } from 'pg';
import { criarHashDeSenha } from '../src/identidades/domain/senha.js';

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

describe('persistencia de identidades, credenciais e vinculos', () => {
  let pool: Pool;
  let database: PrismaClient;

  beforeAll(async () => {
    if (!runtimeUrl || !migrationUrl) {
      throw new Error('As URLs do banco descartavel nao foram configuradas.');
    }

    pool = new Pool({ connectionString: migrationUrl });
    database = new PrismaClient({ adapter: new PrismaPg(pool) });
    await database.$connect();
  });

  beforeEach(async () => {
    await database.$executeRaw`TRUNCATE TABLE public.inspecoes_venda, public.estornos_venda, public.itens_pos_venda, public.operacoes_pos_venda, public.pagamentos_venda, public.aprovacoes_comerciais_venda, public.politicas_comerciais_venda, public.reservas_venda, public.politicas_reserva, public.custos_itens_venda, public.itens_venda_unidades, public.itens_venda, public.chaves_vendas, public.vendas, public.clientes, public.login_limites, public.login_admissoes, public.login_telemetria, public.ordens_servico_anexos, public.trocas_email, public.ordens_servico_pecas_conferencias, public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_utilizadas, public.ordens_servico_decisoes, public.ordens_servico_links_decisao, public.caixa_fechamento_contagens, public.caixa_fechamentos, public.ordens_servico_eventos_financeiros, public.caixa_movimentos, public.chaves_caixa, public.caixas, public.importacoes_produtos, "ordens_servico_identificadores", "ordens_servico_checklist_itens", "ordens_servico_custodia_terceiros", "ordens_servico_custodia_eventos", "ordens_servico_proposta_itens", "ordens_servico_propostas", "ordens_servico_recibo_eventos", "chaves_os", "ordens_servico", public.reconciliacoes_estoque, "chaves_estoque", "movimentos_locais", "saldos_locais", "locais_estoque", "recuperacoes_senha", "convites_administrador", "convite_limites", "eventos_auditoria", "eventos_autenticacao", "sessoes", "usuario_filial_historico", "usuario_credenciais", "usuarios", "identificadores_imei", "unidades_fisicas", "movimentos_estoque", "saldos_estoque", "produtos", "filiais", "categorias", public.empresas_modulos, public.empresas_configuracoes_modulares, "empresas"`;
  });

  afterAll(async () => {
    await database.$disconnect();
    await pool.end();
  });

  async function criarEmpresaComFilial(nome: string) {
    return database.$transaction(async (transaction) => {
      const empresa = await transaction.empresa.create({
        data: { ...cadastroPersistidoParaTeste() },
      });
      const filial = await transaction.filial.create({
        data: {
          empresaId: empresa.id,
          nome,
          cnpj: nome === 'Centro' ? '11222333000181' : '11222333000262',
          endereco: 'Rua de Teste, 1',
          contato: 'teste@empresa.test',
        },
      });
      return { empresa, filial };
    });
  }

  it('rejeita e-mail duplicado globalmente entre perfis', async () => {
    await database.usuario.create({
      data: {
        email: 'global@korus.test',
        nome: 'Super Admin',
        perfil: 'SUPER_ADMIN',
      },
    });

    await expect(
      database.usuario.create({
        data: {
          email: 'global@korus.test',
          nome: 'Outro usuario',
          perfil: 'SUPER_ADMIN',
        },
      }),
    ).rejects.toThrow(/P2002|Unique constraint/);
  });

  it('permite Super Admin sem empresa e administrador somente com empresa', async () => {
    const { empresa } = await criarEmpresaComFilial('Centro');
    const superAdmin = await database.usuario.create({
      data: {
        email: 'super@korus.test',
        nome: 'Super Admin',
        perfil: 'SUPER_ADMIN',
      },
    });
    const administrador = await database.usuario.create({
      data: {
        email: 'admin@korus.test',
        nome: 'Administrador',
        perfil: 'ADMINISTRADOR',
        empresaId: empresa.id,
      },
    });

    expect(superAdmin.empresaId).toBeNull();
    expect(administrador.empresaId).toBe(empresa.id);
    expect(administrador.filialId).toBeNull();
  });

  it('rejeita Super Admin com empresa preenchida', async () => {
    const { empresa } = await criarEmpresaComFilial('Centro');

    await expect(
      database.usuario.create({
        data: {
          email: 'super-com-empresa@korus.test',
          nome: 'Super Admin invalido',
          perfil: 'SUPER_ADMIN',
          empresaId: empresa.id,
        },
      }),
    ).rejects.toThrow(/violates check constraint|P2004|constraint/);
  });

  it('rejeita usuario pendente de ativacao habilitado', async () => {
    await expect(
      database.usuario.create({
        data: {
          email: 'pendente-habilitado@korus.test',
          nome: 'Usuario pendente invalido',
          perfil: 'SUPER_ADMIN',
          estado: 'PENDENTE_ATIVACAO',
          habilitada: true,
        },
      }),
    ).rejects.toThrow(/violates check constraint|P2004|constraint/);
  });

  it('rejeita usuario desativado habilitado', async () => {
    await expect(
      database.usuario.create({
        data: {
          email: 'desativado-habilitado@korus.test',
          nome: 'Usuario desativado invalido',
          perfil: 'SUPER_ADMIN',
          estado: 'DESATIVADA',
          habilitada: true,
        },
      }),
    ).rejects.toThrow(/violates check constraint|P2004|constraint/);
  });

  it('rejeita perfil com vinculo organizacional incompativel', async () => {
    const { empresa } = await criarEmpresaComFilial('Centro');

    await expect(
      database.usuario.create({
        data: {
          email: 'admin-sem-empresa@korus.test',
          nome: 'Administrador invalido',
          perfil: 'ADMINISTRADOR',
        },
      }),
    ).rejects.toThrow(/violates check constraint|P2004|constraint/);

    await expect(
      database.usuario.create({
        data: {
          email: 'operacional-sem-filial@korus.test',
          nome: 'Operacional invalido',
          perfil: 'OPERACIONAL',
          empresaId: empresa.id,
        },
      }),
    ).rejects.toThrow(/violates check constraint|P2004|constraint/);
  });

  it('rejeita operacional apontando para filial de outra empresa', async () => {
    await criarEmpresaComFilial('Centro');
    const outra = await criarEmpresaComFilial('Norte');

    await expect(
      database.usuario.create({
        data: {
          email: 'operacional@korus.test',
          nome: 'Operacional',
          perfil: 'OPERACIONAL',
          empresaId: (await database.empresa.findFirstOrThrow()).id,
          filialId: outra.filial.id,
        },
      }),
    ).rejects.toThrow(/P2003|Foreign key constraint/);
  });

  it('armazena somente hash scrypt e preserva historico do vinculo', async () => {
    const { empresa, filial } = await criarEmpresaComFilial('Centro');
    const senha = 'senha-de-teste-nao-persistida';
    const senhaHash = await criarHashDeSenha(senha);
    const usuario = await database.usuario.create({
      data: {
        email: 'operacional@korus.test',
        nome: 'Operacional',
        perfil: 'OPERACIONAL',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: empresa.id,
        filialId: filial.id,
      },
    });

    const credencial = await database.usuarioCredencial.create({
      data: { usuarioId: usuario.id, senhaHash },
    });
    const historico = await database.usuarioFilialHistorico.create({
      data: {
        usuarioId: usuario.id,
        empresaId: empresa.id,
        filialId: filial.id,
      },
    });

    expect(credencial.senhaHash).toMatch(
      /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/,
    );
    expect(credencial.senhaHash).not.toContain(senha);
    expect(historico.filialId).toBe(filial.id);
    expect(historico.empresaId).toBe(empresa.id);
  });

  it('rejeita dois historicos ativos para o mesmo usuario', async () => {
    const { empresa, filial } = await criarEmpresaComFilial('Centro');
    const outraFilial = await database.filial.create({
      data: {
        empresaId: empresa.id,
        nome: 'Norte',
        cnpj: '11222333000262',
        endereco: 'Rua Norte, 2',
        contato: 'norte@empresa.test',
      },
    });
    const usuario = await database.usuario.create({
      data: {
        email: 'historico-duplicado@korus.test',
        nome: 'Operacional',
        perfil: 'OPERACIONAL',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: empresa.id,
        filialId: filial.id,
      },
    });

    await database.usuarioFilialHistorico.create({
      data: {
        usuarioId: usuario.id,
        empresaId: empresa.id,
        filialId: filial.id,
      },
    });

    await expect(
      database.usuarioFilialHistorico.create({
        data: {
          usuarioId: usuario.id,
          empresaId: empresa.id,
          filialId: outraFilial.id,
        },
      }),
    ).rejects.toThrow(/P2002|Unique constraint/);
  });

  it('permite novo historico ativo depois de encerrar o anterior', async () => {
    const { empresa, filial } = await criarEmpresaComFilial('Centro');
    const outraFilial = await database.filial.create({
      data: {
        empresaId: empresa.id,
        nome: 'Norte',
        cnpj: '11222333000262',
        endereco: 'Rua Norte, 2',
        contato: 'norte@empresa.test',
      },
    });
    const usuario = await database.usuario.create({
      data: {
        email: 'novo-historico@korus.test',
        nome: 'Operacional',
        perfil: 'OPERACIONAL',
        estado: 'ATIVA',
        habilitada: true,
        empresaId: empresa.id,
        filialId: filial.id,
      },
    });
    const anterior = await database.usuarioFilialHistorico.create({
      data: {
        usuarioId: usuario.id,
        empresaId: empresa.id,
        filialId: filial.id,
      },
    });

    await database.$transaction([
      database.usuarioFilialHistorico.update({
        where: { id: anterior.id },
        data: { encerradoEm: new Date() },
      }),
      database.usuario.update({
        where: { id: usuario.id },
        data: { filialId: outraFilial.id },
      }),
    ]);

    await expect(
      database.usuarioFilialHistorico.create({
        data: {
          usuarioId: usuario.id,
          empresaId: empresa.id,
          filialId: outraFilial.id,
        },
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        usuarioId: usuario.id,
        filialId: outraFilial.id,
        encerradoEm: null,
      }),
    );

    await expect(
      database.usuarioFilialHistorico.count({
        where: { usuarioId: usuario.id, encerradoEm: null },
      }),
    ).resolves.toBe(1);
  });
});
