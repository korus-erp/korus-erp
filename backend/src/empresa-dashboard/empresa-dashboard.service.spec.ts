import type {
  ConsolidatedAuthorizationContext,
  FilialAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { EmpresaDashboardRepository } from './empresa-dashboard.repository.js';
import { EmpresaDashboardService } from './empresa-dashboard.service.js';

const context = {
  scope: 'FILIAL',
  access: 'READ_WRITE',
  perfil: 'OPERACIONAL',
  empresaId: '11111111-1111-4111-8111-111111111111',
  filialId: '22222222-2222-4222-8222-222222222222',
  usuarioId: '33333333-3333-4333-8333-333333333333',
  state: { usuario: 'ATIVA', empresa: 'ATIVA', filial: 'ATIVA' },
} as FilialAuthorizationContext;

describe('dashboard da empresa', () => {
  const consultar = vi.fn().mockResolvedValue({ produtosAtivos: 0 });
  const service = new EmpresaDashboardService({
    consultar,
  } as unknown as EmpresaDashboardRepository);

  beforeEach(() => consultar.mockClear());

  it('consulta somente o contexto autorizado de filial e valida o período', async () => {
    await service.consultar(context, { dias: '7' });
    expect(consultar).toHaveBeenCalledWith(context, 7);
    await service.consultar(context, {});
    expect(consultar).toHaveBeenLastCalledWith(context, 30);
    expect(consultar).toHaveBeenCalledTimes(2);
  });

  it('aceita leitura consolidada e rejeita filtros inesperados', async () => {
    const consolidated = {
      ...context,
      scope: 'CONSOLIDATED',
      access: 'READ_ONLY',
      filialId: null,
    } as unknown as ConsolidatedAuthorizationContext;
    await service.consultar(consolidated, {});
    expect(consultar).toHaveBeenCalledWith(consolidated, 30);
    consultar.mockClear();
    expect(() => service.consultar(context, { dias: '90' })).toThrow(
      ApplicationError,
    );
    expect(() =>
      service.consultar(context, { dias: '7', filialId: context.filialId }),
    ).toThrow(ApplicationError);
    expect(consultar).not.toHaveBeenCalled();
  });
});
