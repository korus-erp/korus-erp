import { createHash } from 'node:crypto';
import {
  ApplicationError,
  PublicValidationError,
} from '../common/errors/application-error.js';

export type Captura = {
  produtoId: string;
  nome: string;
  precoUnitario: string;
  capturadoEm: Date;
};

export type PrecoAnterior = Captura & { autorizadoAte?: Date };

export type EscolhaPreco = {
  referencia?: string;
  escolhaPreco?: 'VIGENTE' | 'ANTERIOR';
};

export type ContextoPreco = {
  agora: Date;
  administrador: boolean;
  justificativa?: string;
} & (
  { etapa: 'RASCUNHO' } | { etapa: 'EMISSAO' | 'REVISAO'; validadeAte: Date }
);

const SETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

export function normalizarJustificativaPreco(valor: unknown) {
  if (valor === undefined) return;
  const texto = typeof valor === 'string' ? valor.normalize('NFC').trim() : '';
  if (!texto || Array.from(texto).length > 500 || texto.includes('\0')) {
    throw new PublicValidationError(
      'Informe uma justificativa de 1 a 500 caracteres para a exceção de preço.',
    );
  }
  return texto;
}

export function referencia(p: Omit<Captura, 'capturadoEm'>) {
  return createHash('sha256')
    .update(JSON.stringify([p.produtoId, p.nome, p.precoUnitario]))
    .digest('hex');
}

export function prazoPreco(preco: PrecoAnterior) {
  return (
    preco.autorizadoAte ?? new Date(preco.capturadoEm.getTime() + SETE_DIAS_MS)
  );
}

export function conferirPreco(
  anterior: PrecoAnterior,
  vigente: Captura | undefined,
  agora: Date,
) {
  const preservarAte = prazoPreco(anterior);
  return {
    capturadoEm: anterior.capturadoEm,
    preservarAte,
    vigente: vigente
      ? {
          precoUnitario: vigente.precoUnitario,
          referencia: referencia(vigente),
        }
      : null,
    exigeExcecao: agora > preservarAte,
  };
}

export function resolverPreco(
  escolha: EscolhaPreco,
  vigente: Captura | undefined,
  anterior: PrecoAnterior | undefined,
  contexto: ContextoPreco,
) {
  const validadeAte =
    contexto.etapa === 'RASCUNHO' ? undefined : contexto.validadeAte;
  if (!vigente && validadeAte) {
    throw new PublicValidationError(
      'Remova ou substitua os produtos excluídos antes de emitir.',
    );
  }
  if (
    (escolha.referencia &&
      (!vigente || escolha.referencia !== referencia(vigente))) ||
    (vigente &&
      anterior &&
      !escolha.referencia &&
      (validadeAte || vigente.precoUnitario !== anterior.precoUnitario))
  ) {
    throw new ApplicationError(
      'CONFLICT',
      'Confira novamente os preços do catálogo.',
    );
  }
  if (!vigente && !anterior) {
    throw new ApplicationError('NOT_FOUND', 'Produto indisponível.');
  }
  if (escolha.escolhaPreco === 'ANTERIOR' && !anterior) {
    throw new PublicValidationError(
      'Produto novo usa o preço vigente do catálogo.',
    );
  }
  if (
    vigente &&
    (!anterior ||
      escolha.escolhaPreco === 'VIGENTE' ||
      (escolha.escolhaPreco !== 'ANTERIOR' &&
        (validadeAte || vigente.precoUnitario !== anterior.precoUnitario)))
  ) {
    return { produto: vigente, autorizadoAte: validadeAte };
  }
  // Rascunhos podem manter a linha excluída para que a substituição seja explícita.
  const produto = anterior!;
  if (contexto.etapa === 'REVISAO' && !produto.autorizadoAte) {
    throw new ApplicationError(
      'INTERNAL',
      'O preço da versão anterior deve ter prazo autorizado.',
    );
  }
  const limite = prazoPreco(produto);
  const excecao =
    vigente &&
    escolha.escolhaPreco === 'ANTERIOR' &&
    (contexto.agora > limite ||
      (produto.autorizadoAte && validadeAte && validadeAte > limite));
  let justificativa: string | undefined;
  if (excecao) {
    if (!contexto.administrador) {
      throw new ApplicationError(
        'AUTHORIZATION',
        'Preservar este preço exige Administrador.',
      );
    }
    justificativa = normalizarJustificativaPreco(contexto.justificativa);
    if (!justificativa) {
      throw new PublicValidationError(
        'Informe a justificativa para preservar o preço anterior.',
      );
    }
  }
  return {
    produto,
    autorizadoAte:
      validadeAte && produto.autorizadoAte && !excecao
        ? produto.autorizadoAte
        : (validadeAte ?? produto.autorizadoAte),
    excecao: justificativa && {
      produtoId: produto.produtoId,
      precoUnitario: produto.precoUnitario,
      capturadoEm: produto.capturadoEm.toISOString(),
      prazoAnterior: limite.toISOString(),
      justificativa,
    },
  };
}
