import {
  mascararCpf,
  mascararImei,
  mascararTelefone,
} from './mascaramento.js';

describe('mascaramento de dados pessoais para auditoria', () => {
  it('mascara o CPF mantendo apenas os extremos', () => {
    expect(mascararCpf('52998224725')).toBe('529******25');
    expect(mascararCpf('52998224725')).not.toContain('982247');
  });

  it('mascara o telefone mantendo DDD e os dois últimos dígitos', () => {
    expect(mascararTelefone('11988887777')).toBe('11*******77');
    expect(mascararTelefone('11988887777')).not.toContain('98888');
  });

  it('mascara o IMEI mantendo apenas os quatro últimos dígitos', () => {
    expect(mascararImei('490154203237518')).toBe('***********7518');
    expect(mascararImei('490154203237518')).not.toContain('490154');
  });
});
