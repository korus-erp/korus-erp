import { ApplicationError } from '../common/errors/application-error.js';
import {
  exigeVersaoAutorizada,
  exigeVersaoEmDecisao,
  propostaSituacaoValida,
  situacaoValida,
  transicaoValida,
  validarTransicao,
  type OrdemServicoSituacao,
} from './estados.js';

const PARES_AUTORIZADOS: Array<
  [OrdemServicoSituacao, OrdemServicoSituacao]
> = [
  ['RECEBIDA', 'EM_DIAGNOSTICO'],
  ['RECEBIDA', 'AGUARDANDO_DECISAO'],
  ['EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO'],
  ['AGUARDANDO_DECISAO', 'AUTORIZADA'],
  ['AGUARDANDO_DECISAO', 'RECUSADA_AGUARDANDO_RETIRADA'],
  ['AUTORIZADA', 'EM_EXECUCAO'],
  ['AUTORIZADA', 'EM_TERCEIRO'],
  ['AUTORIZADA', 'AGUARDANDO_DECISAO'],
  ['EM_EXECUCAO', 'EM_TERCEIRO'],
  ['EM_EXECUCAO', 'PRONTA_PARA_RETIRADA'],
  ['EM_EXECUCAO', 'AGUARDANDO_DECISAO'],
  ['EM_TERCEIRO', 'EM_EXECUCAO'],
  ['PRONTA_PARA_RETIRADA', 'ENCERRADA'],
  ['RECUSADA_AGUARDANDO_RETIRADA', 'ENCERRADA'],
];

describe('estados da OS (matriz S04-01)', () => {
  it.each(PARES_AUTORIZADOS)(
    'permite a transição %s -> %s',
    (origem, destino) => {
      expect(transicaoValida(origem, destino)).toBe(true);
      expect(() => validarTransicao(origem, destino)).not.toThrow();
    },
  );

  it('ENCERRADA é terminal', () => {
    expect(transicaoValida('ENCERRADA', 'RECEBIDA')).toBe(false);
    expect(() => validarTransicao('ENCERRADA', 'RECEBIDA')).toThrow(
      ApplicationError,
    );
  });

  it('rejeita transições não previstas na S04-01', () => {
    expect(() => validarTransicao('RECEBIDA', 'AUTORIZADA')).toThrow(
      ApplicationError,
    );
    expect(() => validarTransicao('RECEBIDA', 'EM_EXECUCAO')).toThrow(
      ApplicationError,
    );
    expect(() => validarTransicao('RECEBIDA', 'ENCERRADA')).toThrow(
      ApplicationError,
    );
    expect(() => validarTransicao('AGUARDANDO_DECISAO', 'EM_EXECUCAO')).toThrow(
      ApplicationError,
    );
    expect(() => validarTransicao('PRONTA_PARA_RETIRADA', 'EM_EXECUCAO')).toThrow(
      ApplicationError,
    );
  });

  it('valida e rejeita situações desconhecidas', () => {
    expect(situacaoValida('RECEBIDA')).toBe('RECEBIDA');
    expect(() => situacaoValida('DESCONHECIDA')).toThrow(ApplicationError);
    expect(() => situacaoValida(42)).toThrow(ApplicationError);
  });

  it('valida situações de proposta conforme S04-01', () => {
    expect(propostaSituacaoValida('AGUARDANDO_DECISAO')).toBe(
      'AGUARDANDO_DECISAO',
    );
    expect(() => propostaSituacaoValida('VIGENTE')).toThrow(ApplicationError);
  });

  it('exige versão em decisão apenas para AUTORIZADA', () => {
    expect(exigeVersaoEmDecisao('AUTORIZADA')).toBe(true);
    expect(exigeVersaoEmDecisao('EM_EXECUCAO')).toBe(false);
  });

  it('exige versão autorizada vigente nas situações de execução', () => {
    expect(exigeVersaoAutorizada('EM_EXECUCAO')).toBe(true);
    expect(exigeVersaoAutorizada('EM_TERCEIRO')).toBe(true);
    expect(exigeVersaoAutorizada('PRONTA_PARA_RETIRADA')).toBe(true);
    expect(exigeVersaoAutorizada('AUTORIZADA')).toBe(false);
    expect(exigeVersaoAutorizada('RECEBIDA')).toBe(false);
    expect(exigeVersaoAutorizada('ENCERRADA')).toBe(false);
  });
});
