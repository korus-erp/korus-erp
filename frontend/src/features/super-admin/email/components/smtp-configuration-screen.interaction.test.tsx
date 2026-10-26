import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SmtpConfigurationScreen } from './smtp-configuration-screen';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const config = { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_SECURE: false, SMTP_USER: 'admin',
  SMTP_FROM: 'convites@korus.local', senhaConfigurada: true, versao: 1, origem: 'BANCO' };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

test('edita configuração com confirmação, preserva senha omitida e limpa senha substituída após sucesso', async () => {
  const requests = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const data = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    return Response.json({ ...config, ...data, versao: init?.method === 'POST' ? 2 : 1 });
  });
  vi.stubGlobal('fetch', requests);
  const user = userEvent.setup();
  render(<SmtpConfigurationScreen />);
  const host = await screen.findByRole('textbox', { name: 'Servidor SMTP' });
  await user.clear(host); await user.type(host, 'smtp.exemplo.com');
  expect(screen.queryByLabelText('Nova senha SMTP')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  expect(requests).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Confirmar alteração' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Configuração salva'));
  const first = JSON.parse(String(requests.mock.calls[1][1]?.body)) as Record<string, unknown>;
  expect(first.SMTP_HOST).toBe('smtp.exemplo.com');
  expect(first).not.toHaveProperty('SMTP_PASSWORD');
  await user.click(screen.getByRole('checkbox', { name: 'Substituir ou remover senha SMTP' }));
  await user.type(screen.getByLabelText('Nova senha SMTP'), 'nova-senha-privada');
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar alteração' }));
  await waitFor(() => expect(screen.queryByLabelText('Nova senha SMTP')).toBeNull());
  expect(String(requests.mock.calls[2][1]?.body)).toContain('nova-senha-privada');
  expect(document.body.textContent).not.toContain('nova-senha-privada');
});

test('conflito mantém valores editados e oferece recarregamento', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'POST' ? new Response(null, { status: 409 }) : Response.json(config)));
  const user = userEvent.setup();
  render(<SmtpConfigurationScreen />);
  const host = await screen.findByRole('textbox', { name: 'Servidor SMTP' });
  await user.clear(host); await user.type(host, 'smtp.exemplo.com');
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar alteração' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Outro Super Admin');
  expect((host as HTMLInputElement).value).toBe('smtp.exemplo.com');
  await user.click(screen.getByRole('button', { name: 'Recarregar configuração' }));
  expect((await screen.findByRole('textbox', { name: 'Servidor SMTP' }) as HTMLInputElement).value).toBe('127.0.0.1');
});
