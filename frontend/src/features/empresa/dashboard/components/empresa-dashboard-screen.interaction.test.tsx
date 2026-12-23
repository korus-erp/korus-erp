import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { criarContextoEmpresa } from '../../shell/model/empresa-context';
import { EmpresaDashboardScreen } from './empresa-dashboard-screen';

const empresaId = '11111111-1111-4111-8111-111111111111';
const filialId = '22222222-2222-4222-8222-222222222222';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function resposta(dias: 7 | 30) {
  return {
    periodoDias: dias,
    produtosAtivos: 3,
    produtosCriados: 2,
    movimentos: 1,
    unidadesDisponiveisLoja: 4,
    filiaisAtivas: 2,
    serie: Array.from({ length: dias }, (_, i) => ({
      dia: `2026-11-${String(i + 1).padStart(2, '0')}`,
      produtos: i === 0 ? 2 : 0,
      entradas: i === 0 ? 1 : 0,
      saidas: 0,
      ajustes: 0,
    })),
    recentes: [{ id: 'mov-1', produto: 'Celular real', filial: 'Centro', tipo: 'ENTRADA',
      sentido: 'AUMENTO', quantidade: 1, ocorridoEm: '2026-11-09T12:00:00Z' }],
  };
}

test('operacional consulta apenas a filial vinculada e exibe métricas reais', async () => {
  const request = vi.fn(async (input: RequestInfo | URL) => {
    expect(String(input)).toContain(`/filiais/${filialId}/dashboard?dias=`);
    return Response.json(resposta(String(input).endsWith('dias=7') ? 7 : 30));
  });
  vi.stubGlobal('fetch', request);
  const contexto = criarContextoEmpresa({ usuarioId: 'usuario', perfil: 'OPERACIONAL',
    empresaId, filialId, empresaNomeFantasia: 'Loja Centro',
    filiaisAtivas: [{ id: filialId, nome: 'Centro' }] });
  render(<EmpresaDashboardScreen contexto={contexto} capacidades={["CATALOGO", "ESTOQUE"]} />);
  expect(await screen.findByText('Celular real')).toBeTruthy();
  expect(screen.getByText('Criação de produtos')).toBeTruthy();
  expect(screen.getByText('Movimentações em trânsito')).toBeTruthy();
  expect(screen.getByText(/em breve um gráfico para exibir essas movimentações/)).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole('combobox', { name: 'Período' }), { target: { value: '7' } });
  expect(await screen.findByText('Últimos 7 dias, inclusive excluídos depois')).toBeTruthy();
});

test('dashboard exibe somente os dados da plataforma quando os módulos estão desabilitados', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ periodoDias: 30, filiaisAtivas: 1 }));
  const contexto = criarContextoEmpresa({
    usuarioId: 'usuario', perfil: 'OPERACIONAL', empresaId, filialId,
    empresaNomeFantasia: 'Loja Centro', filiaisAtivas: [{ id: filialId, nome: 'Centro' }],
  });
  render(<EmpresaDashboardScreen contexto={contexto} capacidades={[]} />);
  expect(await screen.findByText('Filiais ativas')).toBeTruthy();
  expect(screen.queryByText('Produtos ativos')).toBeNull();
  expect(screen.queryByText('Unidades disponíveis')).toBeNull();
  expect(screen.queryByText('Movimentações recentes')).toBeNull();
  expect(screen.queryByText('Criação de produtos')).toBeNull();
});

test('administrador vê o mesmo dashboard consolidado com total de filiais ativas', async () => {
  const request = vi.fn(async (input: RequestInfo | URL) => {
    expect(String(input)).toContain(`/empresas/${empresaId}/dashboard?dias=30`);
    return Response.json(resposta(30));
  });
  vi.stubGlobal('fetch', request);
  const contexto = criarContextoEmpresa({ usuarioId: 'admin', perfil: 'ADMINISTRADOR',
    empresaId, filialId: null, empresaNomeFantasia: 'Loja Centro',
    filiaisAtivas: [{ id: filialId, nome: 'Centro' }] });
  render(<EmpresaDashboardScreen contexto={contexto} capacidades={["CATALOGO", "ESTOQUE"]} />);
  expect(await screen.findByText('Celular real')).toBeTruthy();
  expect(screen.getByText('Filiais ativas')).toBeTruthy();
  expect(screen.getByText('Total de filiais incluídas nesta visão')).toBeTruthy();
  expect(screen.getByText('Criação de produtos')).toBeTruthy();
  expect(screen.getByText(/Centro · Entrada/)).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});
