import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import type { AuditEvent } from '../audit/audit.repository.js';
import {
  ProdutosRepository,
  type AlteracaoProduto,
  type NovoProduto,
  type Produto,
} from './produtos.repository.js';
import { parseProduto, valorAuditavel } from './produtos.service.js';
import {
  CAMPOS_CSV,
  CsvInvalido,
  celulaCsv,
  comandoCsv,
  lerCsv,
  motivoPublicoCsv,
  textoCsv,
  type CampoCsv,
  type ErroImportacao,
  type MapaCsv,
} from './produtos-csv.js';

type LinhaPreparada = {
  linha: number;
  id?: string;
  categoria?: { id?: string; nome: string };
  dados: AlteracaoProduto | NovoProduto;
  antes: Produto | null;
};
const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
function escrita(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    !['ADMINISTRADOR', 'OPERACIONAL'].includes(context.perfil)
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'A importação exige escrita na filial autorizada.',
    );
}

@Injectable()
export class ImportacaoProdutosService {
  constructor(private readonly produtos: ProdutosRepository) {}

  async processar(
    context: TenantAuthorizationContext,
    input: unknown,
    confirmar = false,
  ) {
    escrita(context);
    const comando = comandoCsv(input);
    return this.produtos.transaction(context, async (tx) => {
      let arquivo: ReturnType<typeof lerCsv>;
      try {
        arquivo = lerCsv(comando.csv);
      } catch (error) {
        if (error instanceof CsvInvalido)
          return { estado: 'REJEITADA', cabecalhos: [], erros: error.erros };
        throw error;
      }
      const { cabecalhos, registros } = arquivo;
      if (comando.modo === 'LIVRE' && !comando.mapa)
        return { estado: 'MAPEAR', cabecalhos, erros: [] };
      const mapa: MapaCsv =
        comando.modo === 'DEFINIDO'
          ? Object.fromEntries(
              cabecalhos
                .filter((c) => CAMPOS_CSV.includes(c as CampoCsv))
                .map((c) => [c, c]),
            )
          : comando.mapa!;
      const colunas = Object.values(mapa);
      if (
        !colunas.length ||
        colunas.some((c) => !cabecalhos.includes(c)) ||
        new Set(colunas).size !== colunas.length ||
        (comando.modo === 'DEFINIDO' &&
          cabecalhos.some((c) => !CAMPOS_CSV.includes(c as CampoCsv)))
      )
        return {
          estado: 'REJEITADA',
          cabecalhos,
          erros: [
            {
              linha: 1,
              motivo:
                'Cabeçalho ou mapeamento inválido. Use cada coluna uma única vez.',
            },
          ],
        };
      // Canonical field order makes the fingerprint independent of JSON key order.
      const identidade = hash([
        comando.csv,
        CAMPOS_CSV.map((c) => mapa[c] ?? null),
      ]);
      await tx.bloquearImportacao();
      if (await tx.consultarImportacao(identidade))
        return { estado: 'JA_IMPORTADA', cabecalhos, erros: [] };
      const erros: ErroImportacao[] = [];
      const linhas: LinhaPreparada[] = [];
      const ids = new Set<string>();
      const categorias = new Map<string, { id?: string; nome: string }>();
      // Deterministic product lock order also covers other concurrent edits.
      const valores = registros.map((registro) => ({
        ...registro,
        campos: Object.fromEntries(
          CAMPOS_CSV.flatMap((c) => {
            const header = mapa[c];
            if (!header) return [];
            const valor = textoCsv(
              registro.valores[cabecalhos.indexOf(header)],
            ).trim();
            return valor ? [[c, valor]] : [];
          }),
        ) as Partial<Record<CampoCsv, string>>,
      }));
      const idsConsultados = [
        ...new Set(
          valores
            .map((r) => r.campos.id?.toLowerCase())
            .filter((id): id is string => !!id && isValidUuid(id)),
        ),
      ].sort();
      const anteriores = new Map(
        (await tx.consultarParaImportacao(idsConsultados)).map((produto) => [
          produto.id,
          produto,
        ]),
      );
      const nomes = new Map<string, string>();
      for (const registro of valores) {
        const nome = registro.campos.categoria;
        if (nome && !nomes.has(nome.toLowerCase()))
          nomes.set(nome.toLowerCase(), nome);
      }
      const porNome = new Map<string, { id: string; nome: string }[]>();
      for (const categoria of await tx.categoriasPorNomes([
        ...nomes.values(),
      ])) {
        const chave = categoria.consulta.toLowerCase();
        const matches = porNome.get(chave) ?? [];
        matches.push({ id: categoria.id, nome: categoria.nome });
        porNome.set(chave, matches);
      }
      for (const registro of valores) {
        const { campos, linha } = registro;
        try {
          const id = campos.id?.toLowerCase();
          if (id && (!isValidUuid(id) || ids.has(id)))
            throw new ApplicationError(
              'VALIDATION',
              'ID inválido ou repetido no arquivo.',
            );
          if (id) ids.add(id);
          const antes = id ? (anteriores.get(id) ?? null) : null;
          if (id && !antes)
            throw new ApplicationError(
              'VALIDATION',
              'Produto não disponível nesta filial.',
            );
          let categoria: LinhaPreparada['categoria'];
          if (campos.categoria) {
            const chave = campos.categoria.toLowerCase();
            categoria = categorias.get(chave);
            if (!categoria) {
              const matches = porNome.get(chave) ?? [];
              if (matches.length > 1)
                throw new ApplicationError(
                  'VALIDATION',
                  'Categoria ambígua: existem nomes repetidos.',
                );
              if (!matches.length && context.perfil !== 'ADMINISTRADOR')
                throw new ApplicationError(
                  'VALIDATION',
                  'Categoria inexistente. Somente administradores podem criá-la.',
                );
              categoria = matches[0] ?? { nome: campos.categoria };
              categorias.set(chave, categoria);
            }
          }
          if (!id && !categoria)
            throw new ApplicationError(
              'VALIDATION',
              'Categoria obrigatória para novo produto.',
            );
          const {
            id: _id,
            categoria: _categoria,
            controleEstoque,
            ...dadosCsv
          } = campos;
          const dadosBrutos: Record<string, unknown> = { ...dadosCsv };
          // A UUID placeholder only validates syntax for a category not yet created.
          // The real category ID is resolved inside this transaction before writing.
          if (categoria)
            dadosBrutos.categoriaId = categoria.id ?? context.empresaId;
          for (const campo of ['precoVenda', 'precoCusto'])
            if (typeof dadosBrutos[campo] === 'string')
              dadosBrutos[campo] = dadosBrutos[campo].replace(',', '.');
          if (
            id &&
            controleEstoque &&
            controleEstoque !== antes!.controleEstoque
          )
            throw new ApplicationError(
              'VALIDATION',
              'O controle de estoque não pode ser alterado.',
            );
          const dados = id
            ? parseProduto(dadosBrutos, true)
            : parseProduto({ ...dadosBrutos, controleEstoque }, false);
          linhas.push({ linha, id, categoria, dados, antes });
        } catch (error) {
          if (
            !(error instanceof ApplicationError) ||
            error.category !== 'VALIDATION'
          )
            throw error;
          erros.push({ linha, motivo: motivoPublicoCsv(error) });
        }
      }
      if (erros.length) return { estado: 'REJEITADA', cabecalhos, erros };
      const revisao = hash([
        context.empresaId,
        context.filialId,
        identidade,
        linhas,
      ]);
      const resumo = linhas.map((r) => {
        const dados: Record<string, unknown> = {
          ...r.dados,
          ...(r.categoria ? { categoria: r.categoria.nome } : {}),
        };
        return {
          linha: r.linha,
          acao: r.id ? 'ATUALIZAR' : 'CRIAR',
          nome: r.dados.nome ?? r.antes!.nome,
          categoria: r.categoria?.nome ?? null,
          valores: Object.fromEntries(
            CAMPOS_CSV.flatMap((c) =>
              typeof dados[c] === 'string' ? [[c, dados[c]]] : [],
            ),
          ),
        };
      });
      const novasCategorias = [...categorias.values()]
        .filter((c) => !c.id)
        .map((c) => c.nome);
      if (!confirmar)
        return {
          estado: 'PREVIA',
          cabecalhos,
          erros: [],
          revisao,
          linhas: resumo,
          novasCategorias,
        };
      if (comando.revisao !== revisao)
        return {
          estado: 'REJEITADA',
          cabecalhos,
          erros: [
            {
              linha: 0,
              motivo:
                'Os dados mudaram ou a prévia não foi confirmada. Gere uma nova prévia.',
            },
          ],
        };
      const eventos: AuditEvent[] = [];
      const criadas = await tx.criarCategorias(novasCategorias);
      for (const criada of criadas) {
        categorias.get(criada.nome.toLowerCase())!.id = criada.id;
        eventos.push({
          ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
          acao: 'CRIAR_CATEGORIA',
          entidade: 'CATEGORIA',
          entidadeId: criada.id,
          resultado: 'SUCESSO',
          escopo: 'OPERACIONAL',
          empresaId: context.empresaId,
          filialId: null,
          antes: null,
          depois: { nome: criada.nome },
        });
      }
      const produtos = await tx.gravarImportacao(
        linhas.map((linha) => ({
          id: linha.id,
          dados: {
            ...linha.dados,
            ...(linha.categoria ? { categoriaId: linha.categoria.id! } : {}),
          },
        })),
      );
      eventos.push(
        ...produtos.map((produto, index) =>
          this.eventoProduto(context, linhas[index]!, produto),
        ),
      );
      await tx.auditarImportacao(eventos);
      await tx.registrarImportacao(identidade);
      return {
        estado: 'IMPORTADA',
        cabecalhos,
        erros: [],
        criados: linhas.filter((r) => !r.id).length,
        atualizados: linhas.filter((r) => !!r.id).length,
      };
    });
  }

  private eventoProduto(
    context: FilialAuthorizationContext,
    linha: LinhaPreparada,
    produto: Produto,
  ): AuditEvent {
    return {
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao: linha.id ? 'EDITAR_PRODUTO' : 'CRIAR_PRODUTO',
      entidade: 'PRODUTO',
      entidadeId: produto.id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: context.empresaId,
      filialId: context.filialId,
      antes: linha.antes ? valorAuditavel(linha.antes) : null,
      depois: valorAuditavel(produto),
    };
  }

  exportar(context: TenantAuthorizationContext) {
    return this.produtos.transaction(context, async (tx) => {
      const linhas = [CAMPOS_CSV.join(';')];
      for (const { produto, categoria } of await tx.exportarProdutos()) {
        linhas.push(
          CAMPOS_CSV.map((c) =>
            celulaCsv(c === 'categoria' ? categoria : produto[c]),
          ).join(';'),
        );
      }
      return '\uFEFF' + linhas.join('\r\n') + '\r\n';
    });
  }
}
