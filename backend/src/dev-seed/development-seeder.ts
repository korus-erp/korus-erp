import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { criarHashDeSenha } from '../identidades/domain/senha.js';
import { hashDoComando, normalizarComando } from '../estoque/movimento.js';
import { seedCompanies, seedId } from './seed-data.js';

const actor = {
  tipo: 'SISTEMA',
  identificadorTecnico: 'korus.dev.seed.v1',
} as const;
const marker = 'APLICAR_SEED_DESENVOLVIMENTO';

export class SeedError extends Error {}

export function validateSeedTarget(environment: NodeJS.ProcessEnv): string {
  if (environment.NODE_ENV === 'production')
    throw new SeedError('Seed indisponível em produção.');
  const value = environment.MIGRATION_DATABASE_URL;
  if (!value) throw new SeedError('MIGRATION_DATABASE_URL não configurada.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SeedError('Destino de seed inválido.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/korus_dev' ||
    url.username !== 'korus_migrator' ||
    !url.password
  ) {
    throw new SeedError(
      'O seed aceita somente korus_dev local com korus_migrator.',
    );
  }
  return value;
}

export function validateSeedPassword(value: string | undefined): string {
  if (
    !value ||
    value.length < 8 ||
    value.length > 36 ||
    !/\p{L}/u.test(value) ||
    !/[0-9]/.test(value)
  ) {
    throw new SeedError(
      'Defina KORUS_DEV_SEED_PASSWORD com 8–36 caracteres, letras e números.',
    );
  }
  return value;
}

export class DevelopmentSeeder {
  constructor(
    private readonly database: PrismaClient,
    private readonly auditFactory = new PrismaAuditRepositoryFactory(),
  ) {}

  async run(password: string): Promise<'created' | 'already-exists'> {
    validateSeedPassword(password);
    const users = seedCompanies.flatMap((company) => [
      company.admin,
      ...company.branches.map((branch) => branch.operator),
    ]);
    const passwordHashes = new Map(
      await Promise.all(
        users.map(
          async (user) => [user.id, await criarHashDeSenha(password)] as const,
        ),
      ),
    );

    return this.database.$transaction(
      async (tx) => {
        const [identity] = await tx.$queryRaw<
          Array<{ roleName: string; databaseName: string }>
        >`
        SELECT current_user AS "roleName", current_database() AS "databaseName"`;
        if (
          identity?.roleName !== 'korus_migrator' ||
          !/^korus_(?:dev|test_[a-z0-9_]+)$/.test(identity.databaseName)
        ) {
          throw new SeedError(
            'O seed exige o banco local de desenvolvimento e korus_migrator.',
          );
        }
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('korus.dev.seed.v1'))::text`;
        const existing = await tx.eventoAuditoria.findFirst({
          where: {
            acao: marker,
            atorIdentificadorTecnico: actor.identificadorTecnico,
          },
          select: { id: true },
        });
        if (existing) {
          await this.verifyExisting(tx);
          return 'already-exists';
        }

        const companyIds = seedCompanies.map((company) => company.id);
        const branchIds = seedCompanies.flatMap((company) =>
          company.branches.map((branch) => branch.id),
        );
        if (
          (await tx.empresa.count({
            where: {
              OR: [
                { id: { in: companyIds } },
                { cnpj: { in: seedCompanies.map((company) => company.cnpj) } },
              ],
            },
          })) ||
          (await tx.filial.count({
            where: {
              OR: [
                { id: { in: branchIds } },
                {
                  cnpj: {
                    in: seedCompanies.flatMap((company) =>
                      company.branches.map((branch) => branch.cnpj),
                    ),
                  },
                },
              ],
            },
          })) ||
          (await tx.usuario.count({
            where: {
              OR: [
                { id: { in: users.map((user) => user.id) } },
                { email: { in: users.map((user) => user.email) } },
              ],
            },
          }))
        ) {
          throw new SeedError(
            'Há dados que conflitam com o seed; nenhuma alteração foi feita.',
          );
        }

        const audit = this.auditFactory.forTransaction(tx);
        for (const company of seedCompanies) {
          await tx.empresa.create({
            data: {
              id: company.id,
              razaoSocial: `${company.name} Ltda`,
              nomeFantasia: company.name,
              cnpj: company.cnpj,
              status: 'ATIVA',
            },
          });
          await audit.append({
            ator: actor,
            acao: 'CRIAR_EMPRESA',
            entidade: 'EMPRESA',
            entidadeId: company.id,
            resultado: 'SUCESSO',
            escopo: 'ADMINISTRATIVO',
            empresaId: company.id,
            filialId: null,
            antes: null,
            depois: { nomeFantasia: company.name, cnpj: company.cnpj },
          });
          for (const branch of company.branches) {
            await tx.filial.create({
              data: {
                id: branch.id,
                empresaId: company.id,
                nome: branch.name,
                cnpj: branch.cnpj,
                endereco: branch.address,
                contato: branch.contact,
                ativa: true,
              },
            });
            await audit.append({
              ator: actor,
              acao: 'CRIAR_FILIAL',
              entidade: 'FILIAL',
              entidadeId: branch.id,
              resultado: 'SUCESSO',
              escopo: 'ADMINISTRATIVO',
              empresaId: company.id,
              filialId: branch.id,
              antes: null,
              depois: { nome: branch.name, cnpj: branch.cnpj },
            });
            await tx.localEstoque.create({
              data: {
                id: branch.localId,
                empresaId: company.id,
                filialId: branch.id,
                codigo: 'VITRINE',
                descricao: 'Vitrine',
                ativo: true,
                protegido: false,
              },
            });
            await audit.append({
              ator: actor,
              acao: 'CRIAR_LOCAL',
              entidade: 'LOCAL_ESTOQUE',
              entidadeId: branch.localId,
              resultado: 'SUCESSO',
              escopo: 'OPERACIONAL',
              empresaId: company.id,
              filialId: branch.id,
              antes: null,
              depois: { codigo: 'VITRINE' },
            });
          }

          await this.createUser(
            tx,
            company.id,
            null,
            company.admin,
            'ADMINISTRADOR',
            passwordHashes.get(company.admin.id)!,
          );
          for (const branch of company.branches) {
            await this.createUser(
              tx,
              company.id,
              branch.id,
              branch.operator,
              'OPERACIONAL',
              passwordHashes.get(branch.operator.id)!,
            );
          }
          for (const category of company.categories) {
            await tx.categoria.create({
              data: {
                id: category.id,
                empresaId: company.id,
                nome: category.name,
              },
            });
            await audit.append({
              ator: actor,
              acao: 'CRIAR_CATEGORIA',
              entidade: 'CATEGORIA',
              entidadeId: category.id,
              resultado: 'SUCESSO',
              escopo: 'OPERACIONAL',
              empresaId: company.id,
              filialId: null,
              antes: null,
              depois: { nome: category.name },
            });
          }
          for (const branch of company.branches) {
            for (const product of branch.products) {
              await tx.produto.create({
                data: {
                  id: product.id,
                  empresaId: company.id,
                  filialId: branch.id,
                  categoriaId: product.categoryId,
                  nome: product.name,
                  controleEstoque: product.control,
                  marca:
                    product.control === 'UNIDADES' ? 'Korus Demo' : 'Korus',
                  modelo:
                    product.control === 'UNIDADES' ? 'Modelo X' : 'USB-C 20W',
                  condicao: 'NOVO',
                  precoCusto: new Prisma.Decimal(product.cost),
                  precoVenda: new Prisma.Decimal(product.price),
                },
              });
              await audit.append({
                ator: actor,
                acao: 'CRIAR_PRODUTO',
                entidade: 'PRODUTO',
                entidadeId: product.id,
                resultado: 'SUCESSO',
                escopo: 'OPERACIONAL',
                empresaId: company.id,
                filialId: branch.id,
                antes: null,
                depois: {
                  nome: product.name,
                  controleEstoque: product.control,
                },
              });
              for (const unit of product.units) {
                await tx.unidadeFisica.create({
                  data: {
                    id: unit.id,
                    empresaId: company.id,
                    filialId: branch.id,
                    produtoId: product.id,
                  },
                });
                await tx.identificadorImei.create({
                  data: {
                    imei: unit.imei,
                    unidadeId: unit.id,
                    empresaId: company.id,
                    filialId: branch.id,
                  },
                });
              }
              const command = normalizarComando({
                produtoId: product.id,
                localId: branch.localId,
                tipo: 'ENTRADA',
                classificacao: 'PROPRIO_LOJA',
                quantidade: product.quantity,
                ...(product.units.length
                  ? { unidadesIds: product.units.map((unit) => unit.id) }
                  : {}),
                custoUnitario: product.cost,
                origem: 'Carga inicial de desenvolvimento',
                chaveIdempotencia: seedId(`movimento:${product.id}`),
              });
              const movementId = seedId(`registro-movimento:${product.id}`);
              await tx.movimentoEstoque.create({
                data: {
                  id: movementId,
                  empresaId: company.id,
                  filialId: branch.id,
                  produtoId: product.id,
                  localId: branch.localId,
                  classificacao: command.classificacao,
                  tipo: command.tipo,
                  sentido: command.sentido,
                  quantidade: command.quantidade,
                  unidadesIds: command.unidadesIds ?? [],
                  custoUnitario: new Prisma.Decimal(product.cost),
                  origem: command.origem,
                  destino: command.destino,
                  justificativa: command.justificativa,
                  observacao: command.observacao,
                  operacaoVinculadaId: command.operacaoVinculadaId,
                  chaveIdempotencia: command.chaveIdempotencia,
                  hashConteudo: hashDoComando(branch.id, command),
                  disponivelAnterior: 0,
                  disponivelPosterior: product.quantity,
                  atorUsuarioId: company.admin.id,
                },
              });
              if (product.units.length) {
                await tx.unidadeFisica.updateMany({
                  where: { id: { in: product.units.map((unit) => unit.id) } },
                  data: {
                    conferida: true,
                    classificacaoAtual: 'PROPRIO_LOJA',
                    localAtualId: branch.localId,
                  },
                });
              }
              await tx.saldoEstoque.create({
                data: {
                  empresaId: company.id,
                  filialId: branch.id,
                  produtoId: product.id,
                  classificacao: 'PROPRIO_LOJA',
                  quantidadeDisponivel: product.quantity,
                },
              });
              await tx.saldoLocal.create({
                data: {
                  empresaId: company.id,
                  filialId: branch.id,
                  produtoId: product.id,
                  localId: branch.localId,
                  quantidade: product.quantity,
                },
              });
              await audit.append({
                ator: { tipo: 'USUARIO', usuarioId: company.admin.id },
                acao: 'ENTRADA_ESTOQUE',
                entidade: 'MOVIMENTO_ESTOQUE',
                entidadeId: movementId,
                resultado: 'SUCESSO',
                escopo: 'OPERACIONAL',
                empresaId: company.id,
                filialId: branch.id,
                antes: { disponivel: 0 },
                depois: { disponivel: product.quantity, produtoId: product.id },
              });
            }
          }
        }
        await audit.append({
          ator: actor,
          acao: marker,
          entidade: 'EMPRESA',
          entidadeId: seedCompanies[0].id,
          resultado: 'SUCESSO',
          escopo: 'ADMINISTRATIVO',
          empresaId: seedCompanies[0].id,
          filialId: null,
          antes: null,
          depois: { versao: 1, empresas: 2, filiais: 5, usuarios: 7 },
        });
        return 'created';
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  }

  private async createUser(
    tx: Prisma.TransactionClient,
    empresaId: string,
    filialId: string | null,
    user: { id: string; name: string; email: string },
    perfil: 'ADMINISTRADOR' | 'OPERACIONAL',
    passwordHash: string,
  ) {
    await tx.usuario.create({
      data: {
        id: user.id,
        empresaId,
        filialId,
        nome: user.name,
        email: user.email,
        perfil,
        estado: 'ATIVA',
        habilitada: true,
        credencial: {
          create: { senhaHash: passwordHash, algoritmo: 'scrypt' },
        },
      },
    });
    if (filialId)
      await tx.usuarioFilialHistorico.create({
        data: {
          usuarioId: user.id,
          empresaId,
          filialId,
        },
      });
    await this.auditFactory.forTransaction(tx).append({
      ator: actor,
      acao: 'CRIAR_USUARIO',
      entidade: 'USUARIO',
      entidadeId: user.id,
      resultado: 'SUCESSO',
      escopo: 'ADMINISTRATIVO',
      empresaId,
      filialId,
      antes: null,
      depois: { perfil, estado: 'ATIVA', habilitada: true },
    });
  }

  private async verifyExisting(tx: Prisma.TransactionClient): Promise<void> {
    const branches = seedCompanies.flatMap((company) => company.branches);
    const users = seedCompanies.flatMap((company) => [
      company.admin,
      ...company.branches.map((branch) => branch.operator),
    ]);
    const products = branches.flatMap((branch) => branch.products);
    const units = products.flatMap((product) => product.units);
    const counts = await Promise.all([
      tx.empresa.count({
        where: { id: { in: seedCompanies.map((company) => company.id) } },
      }),
      tx.filial.count({
        where: { id: { in: branches.map((branch) => branch.id) } },
      }),
      tx.usuario.count({ where: { id: { in: users.map((user) => user.id) } } }),
      tx.usuarioCredencial.count({
        where: { usuarioId: { in: users.map((user) => user.id) } },
      }),
      tx.categoria.count({
        where: {
          id: {
            in: seedCompanies.flatMap((company) =>
              company.categories.map((category) => category.id),
            ),
          },
        },
      }),
      tx.produto.count({
        where: { id: { in: products.map((product) => product.id) } },
      }),
      tx.unidadeFisica.count({
        where: { id: { in: units.map((unit) => unit.id) } },
      }),
      tx.movimentoEstoque.count({
        where: {
          id: {
            in: products.map((product) =>
              seedId(`registro-movimento:${product.id}`),
            ),
          },
        },
      }),
    ]);
    if (
      counts.some(
        (count, index) => count !== [2, 5, 7, 7, 4, 10, 10, 10][index],
      )
    ) {
      throw new SeedError(
        'O seed existente está incompleto ou foi alterado; nenhuma alteração foi feita.',
      );
    }
  }
}
