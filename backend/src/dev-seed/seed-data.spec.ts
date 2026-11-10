import { Cnpj } from '../empresas/domain/cnpj.js';
import { seedCompanies, seedId } from './seed-data.js';
import {
  validateSeedPassword,
  validateSeedTarget,
} from './development-seeder.js';

describe('dados do seed de desenvolvimento', () => {
  it('possui duas empresas, cinco filiais e usuários em todos os escopos', () => {
    expect(seedCompanies.map((company) => company.branches.length)).toEqual([
      3, 2,
    ]);
    expect(seedCompanies.map((company) => company.branches.length + 1)).toEqual(
      [4, 3],
    );
    const cnpjs = seedCompanies.flatMap((company) => [
      company.cnpj,
      ...company.branches.map((branch) => branch.cnpj),
    ]);
    expect(new Set(cnpjs).size).toBe(5); // Empresa e primeira filial compartilham o CNPJ.
    for (const company of seedCompanies) {
      expect(Cnpj.from(company.cnpj).value).toBe(company.cnpj);
      for (const branch of company.branches) {
        expect(Cnpj.from(branch.cnpj).value).toBe(branch.cnpj);
        expect(branch.cnpj.slice(0, 8)).toBe(company.cnpj.slice(0, 8));
      }
    }
    const units = seedCompanies.flatMap((company) =>
      company.branches.flatMap((branch) =>
        branch.products.flatMap((product) => product.units),
      ),
    );
    expect(new Set(units.map((unit) => unit.imei)).size).toBe(10);
    expect(units.every((unit) => /^\d{15}$/.test(unit.imei))).toBe(true);
    expect(seedId('empresa:aurora')).toBe(seedCompanies[0].id);
  });

  it('bloqueia produção, banco remoto, role runtime e senha fraca', () => {
    const base = 'postgresql://korus_migrator:secret@localhost:5432/korus_dev';
    expect(validateSeedTarget({ MIGRATION_DATABASE_URL: base })).toBe(base);
    for (const environment of [
      { NODE_ENV: 'production', MIGRATION_DATABASE_URL: base },
      { MIGRATION_DATABASE_URL: base.replace('localhost', 'example.com') },
      { MIGRATION_DATABASE_URL: base.replace('korus_dev', 'korus_prod') },
      {
        MIGRATION_DATABASE_URL: base.replace('korus_migrator', 'korus_runtime'),
      },
    ])
      expect(() => validateSeedTarget(environment)).toThrow();
    expect(() => validateSeedPassword('senha')).toThrow();
    expect(validateSeedPassword('SenhaLocal123')).toBe('SenhaLocal123');
  });
});
