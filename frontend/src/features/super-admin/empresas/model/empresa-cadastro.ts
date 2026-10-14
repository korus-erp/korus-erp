import { isEmpresaListItem, type EmpresaListItem } from "./empresa-list-item.ts";

export type EmpresaFields = { razaoSocial: string; nomeFantasia: string; cnpj: string };
export type PrimeiraFilialFields = { nome: string; cnpj: string; endereco: string; contato: string };
export type AdministradorInicialFields = { nome: string; email: string };
export type CadastroEmpresa = EmpresaFields & { primeiraFilial: PrimeiraFilialFields; administrador: AdministradorInicialFields };
export type EmpresaCriada = EmpresaListItem & {
  administrador: { id: string; empresaId: string; estado: "PENDENTE_ATIVACAO" };
};

const COMPANY_KEYS = ["razaoSocial", "nomeFantasia", "cnpj"] as const;
const BRANCH_KEYS = ["nome", "cnpj", "endereco", "contato"] as const;
const ADMIN_KEYS = ["nome", "email"] as const;
const ADMIN_EMAIL_FORMAT = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key));
}

// Mirrors backend Cnpj.from for immediate form feedback. The backend remains authoritative.
export function normalizeCnpj(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase().replace(/[.\-/\s]/g, "");
  if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(normalized) || new Set(normalized).size === 1) return null;
  const digit = (base: string, weights: number[]) => {
    const sum = [...base].reduce((total, character, index) => total + (character.charCodeAt(0) - 48) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const firstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const first = digit(normalized.slice(0, 12), firstWeights);
  const second = digit(`${normalized.slice(0, 12)}${first}`, [6, ...firstWeights]);
  return normalized.slice(12) === `${first}${second}` ? normalized : null;
}

function required(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function normalizeAdminName(value: unknown): string | null {
  const name = required(value);
  return name && name.length <= 200 ? name : null;
}

export function normalizeAdminEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 254) return null;
  const email = value.trim();
  return ADMIN_EMAIL_FORMAT.test(email) ? email : null;
}

export function isEmpresaCriada(value: unknown): value is EmpresaCriada {
  if (!isEmpresaListItem(value)) return false;
  const admin = (value as { administrador?: unknown }).administrador;
  if (!admin || typeof admin !== "object" || Array.isArray(admin)) return false;
  const fields = admin as Record<string, unknown>;
  return typeof fields.id === "string" && UUID.test(fields.id) &&
    fields.empresaId === value.id && fields.estado === "PENDENTE_ATIVACAO";
}

export function normalizeCompany(input: unknown, partial = false): Partial<EmpresaFields> | null {
  if (!exactObject(input, COMPANY_KEYS)) return null;
  if (!partial && COMPANY_KEYS.some((key) => !Object.hasOwn(input, key))) return null;
  if (partial && !Object.keys(input).length) return null;
  const output: Partial<EmpresaFields> = {};
  for (const key of COMPANY_KEYS) {
    if (!Object.hasOwn(input, key)) continue;
    const value = key === "cnpj" ? normalizeCnpj(input[key]) : required(input[key]);
    if (!value) return null;
    output[key] = value;
  }
  return output;
}

export function normalizeCadastro(input: unknown): CadastroEmpresa | null {
  if (!exactObject(input, [...COMPANY_KEYS, "primeiraFilial", "administrador"]) ||
    Object.keys(input).length !== 5 || !exactObject(input.primeiraFilial, BRANCH_KEYS) ||
    Object.keys(input.primeiraFilial).length !== 4 || !exactObject(input.administrador, ADMIN_KEYS) ||
    Object.keys(input.administrador).length !== 2) return null;
  const company = normalizeCompany({ razaoSocial: input.razaoSocial, nomeFantasia: input.nomeFantasia, cnpj: input.cnpj });
  const branch = input.primeiraFilial;
  const admin = input.administrador;
  const nome = required(branch.nome);
  const cnpj = normalizeCnpj(branch.cnpj);
  const endereco = required(branch.endereco);
  const contato = required(branch.contato);
  const adminName = normalizeAdminName(admin.nome);
  const adminEmail = normalizeAdminEmail(admin.email);
  if (!company || !nome || !cnpj || !endereco || !contato ||
    !adminName || !adminEmail || company.cnpj!.slice(0, 8) !== cnpj.slice(0, 8)) return null;
  return { ...company as EmpresaFields, primeiraFilial: { nome, cnpj, endereco, contato },
    administrador: { nome: adminName, email: adminEmail } };
}

export function companyPatch(current: EmpresaListItem, values: EmpresaFields): Partial<EmpresaFields> | null {
  const normalized = normalizeCompany(values) as EmpresaFields | null;
  if (!normalized) return null;
  const patch: Partial<EmpresaFields> = {};
  for (const key of COMPANY_KEYS) {
    if (normalized[key] !== current[key]) patch[key] = normalized[key];
  }
  return patch;
}

export function firstInvalidCompanyField(form: CadastroEmpresa, creating: boolean): string | null {
  if (!required(form.razaoSocial)) return "empresa-razao";
  if (!required(form.nomeFantasia)) return "empresa-fantasia";
  if (!normalizeCnpj(form.cnpj)) return "empresa-cnpj-edit";
  if (!creating) return null;
  if (!required(form.primeiraFilial.nome)) return "filial-nome";
  const branchCnpj = normalizeCnpj(form.primeiraFilial.cnpj);
  if (!branchCnpj || branchCnpj.slice(0, 8) !== normalizeCnpj(form.cnpj)!.slice(0, 8)) return "filial-cnpj";
  if (!required(form.primeiraFilial.endereco)) return "filial-endereco";
  if (!required(form.primeiraFilial.contato)) return "filial-contato";
  if (!normalizeAdminName(form.administrador.nome)) return "administrador-nome";
  if (!normalizeAdminEmail(form.administrador.email)) return "administrador-email";
  return null;
}
