import { createHash } from 'node:crypto';
import { Cnpj } from '../empresas/domain/cnpj.js';

const roots = [
  {
    key: 'aurora',
    root: '48572619',
    name: 'Korus Demonstração Aurora',
    branches: 3,
  },
  {
    key: 'horizonte',
    root: '71938452',
    name: 'Korus Demonstração Horizonte',
    branches: 2,
  },
] as const;

export function seedId(key: string): string {
  const hex = createHash('sha256')
    .update(`korus.dev.seed.v1:${key}`)
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function digit(base: string, weights: number[]): number {
  const sum = base
    .split('')
    .reduce((total, value, index) => total + Number(value) * weights[index], 0);
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

function cnpj(root: string, branch: number): string {
  const base = `${root}${String(branch).padStart(4, '0')}`;
  const first = digit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Cnpj.from(
    `${base}${first}${digit(`${base}${first}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])}`,
  ).value;
}

function imei(company: number, branch: number, unit: number): string {
  const base = `35${company}${branch}${unit}`.padEnd(14, '0');
  const sum = base.split('').reduce((total, value, index) => {
    const doubled = Number(value) * (index % 2 === 1 ? 2 : 1);
    return total + Math.floor(doubled / 10) + (doubled % 10);
  }, 0);
  return `${base}${(10 - (sum % 10)) % 10}`;
}

export const seedCompanies = roots.map((company, companyIndex) => {
  const companyId = seedId(`empresa:${company.key}`);
  const adminId = seedId(`usuario:${company.key}:admin`);
  const categories = [
    { id: seedId(`categoria:${company.key}:celulares`), name: 'Celulares' },
    { id: seedId(`categoria:${company.key}:acessorios`), name: 'Acessórios' },
  ];
  const branches = Array.from({ length: company.branches }, (_, index) => {
    const number = index + 1;
    const branchKey = `${company.key}:${number}`;
    const filialId = seedId(`filial:${branchKey}`);
    return {
      id: filialId,
      name: `Loja ${number} ${company.name}`,
      cnpj: cnpj(company.root, number),
      address: `Rua de Demonstração ${number}, ${100 + number}`,
      contact: `loja${number}.${company.key}@seed.korus.test`,
      operator: {
        id: seedId(`usuario:${branchKey}:operacional`),
        name: `Operacional ${company.key} ${number}`,
        email: `operacional.${company.key}.${number}@seed.korus.test`,
      },
      localId: seedId(`local:${branchKey}:vitrine`),
      products: [
        {
          id: seedId(`produto:${branchKey}:telefone`),
          name: `Smartphone demonstração ${number}`,
          control: 'UNIDADES' as const,
          categoryId: categories[0].id,
          price: '1299.90',
          cost: '850.00',
          quantity: 2,
          units: [1, 2].map((unit) => ({
            id: seedId(`unidade:${branchKey}:${unit}`),
            imei: imei(companyIndex + 1, number, unit),
          })),
        },
        {
          id: seedId(`produto:${branchKey}:carregador`),
          name: `Carregador USB-C demonstração ${number}`,
          control: 'QUANTIDADE' as const,
          categoryId: categories[1].id,
          price: '49.90',
          cost: '22.00',
          quantity: 12,
          units: [],
        },
      ],
    };
  });
  return {
    id: companyId,
    name: company.name,
    cnpj: cnpj(company.root, 1),
    admin: {
      id: adminId,
      name: `Administrador ${company.key}`,
      email: `admin.${company.key}@seed.korus.test`,
    },
    categories,
    branches,
  };
});
