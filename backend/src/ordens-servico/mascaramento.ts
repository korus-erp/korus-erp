/**
 * Máscaras para dados pessoais em eventos de auditoria e outros registros
 * administrativos. Nunca registrar CPF, telefone ou IMEI completos fora da
 * tabela de negócio protegida por RLS (RNF-108).
 */
export function mascararCpf(cpf: string): string {
  return `${cpf.slice(0, 3)}******${cpf.slice(-2)}`;
}

export function mascararTelefone(telefone: string): string {
  return `${telefone.slice(0, 2)}${'*'.repeat(
    Math.max(0, telefone.length - 4),
  )}${telefone.slice(-2)}`;
}

export function mascararImei(imei: string): string {
  return `***********${imei.slice(-4)}`;
}
