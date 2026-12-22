import { describe, expect, it } from 'vitest';
import { validarRascunho, validarPublicacao } from './tema.js';

describe('tema de empresa', () => {
  it('aceita a paleta Korus e recusa uma paleta cujo foco tem contraste insuficiente', () => {
    expect(() => validarPublicacao(validarRascunho({
      nome: 'Loja Central',
      primaria: '#22C55E',
      secundaria: '#0F172A',
      cabecalho: 'SECUNDARIA',
    }))).not.toThrow();
    expect(() => validarPublicacao(validarRascunho({
      primaria: '#FFFFFF',
      secundaria: '#FFFFFF',
      cabecalho: 'SECUNDARIA',
    }))).toThrow();
  });
});
