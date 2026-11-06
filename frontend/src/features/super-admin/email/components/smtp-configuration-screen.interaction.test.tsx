import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { SmtpConfigurationScreen } from './smtp-configuration-screen';
import { ToastProvider } from '@/components/ui/toast';

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const config = { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1025', SMTP_SECURE: false, SMTP_USER: 'admin',
  SMTP_FROM: 'convites@korus.local', senhaConfigurada: true, versao: 1, origem: 'BANCO' };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

test('validação nativa mantém detalhes associados, dados e um único resumo até a correção', async () => {
  const requests = vi.fn(async () => Response.json(config));
  vi.stubGlobal('fetch', requests);
  const user = userEvent.setup();
  render(<ToastProvider><SmtpConfigurationScreen /></ToastProvider>);
  const port = await screen.findByLabelText<HTMLInputElement>('Porta SMTP');
  const sender = screen.getByLabelText<HTMLInputElement>('E-mail remetente');
  await user.clear(port); await user.type(port, '65536');
  await user.clear(sender); await user.type(sender, 'invalido');
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  expect(requests).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Fechar aviso: Revise os dados' })).toHaveLength(1);
  expect(port.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(port.getAttribute('aria-describedby')!)?.textContent).toBe('Informe uma porta inteira entre 1 e 65535.');
  expect(document.getElementById(sender.getAttribute('aria-describedby')!)?.textContent).toBe('Informe um e-mail válido.');
  await user.click(screen.getByRole('button', { name: 'Fechar aviso: Revise os dados' }));
  expect(screen.getByText('Informe um e-mail válido.')).toBeTruthy();
  expect(port.value).toBe('65536'); expect(sender.value).toBe('invalido');
  await user.clear(port); await user.type(port, '587');
  await user.clear(sender); await user.type(sender, 'convites@korus.com');
  expect(port.getAttribute('aria-invalid')).toBeNull();
  expect(sender.getAttribute('aria-describedby')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
});

test('destinatário inválido mantém explicação acessível e não solicita envio', async () => {
  const requests = vi.fn(async () => Response.json(config));
  vi.stubGlobal('fetch', requests);
  const user = userEvent.setup();
  render(<ToastProvider><SmtpConfigurationScreen /></ToastProvider>);
  const recipient = await screen.findByLabelText<HTMLInputElement>('E-mail destinatário do teste');
  await user.type(recipient, 'invalido');
  await user.click(screen.getByRole('button', { name: 'Enviar e-mail de teste' }));
  expect(requests).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(recipient.getAttribute('aria-invalid')).toBe('true');
  await user.click(screen.getByRole('button', { name: 'Fechar aviso: Revise os dados' }));
  expect(document.getElementById(recipient.getAttribute('aria-describedby')!)?.textContent).toBe('Informe um e-mail válido.');
  expect(recipient.value).toBe('invalido');
});

test('edita configuração com confirmação, preserva senha omitida e limpa senha substituída após sucesso', async () => {
  const requests = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const data = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    return Response.json({ ...config, ...data, versao: init?.method === 'POST' ? 2 : 1 });
  });
  vi.stubGlobal('fetch', requests);
  const user = userEvent.setup();
  render(<ToastProvider><SmtpConfigurationScreen /></ToastProvider>);
  const host = await screen.findByRole('textbox', { name: 'Servidor SMTP' });
  await user.clear(host); await user.type(host, 'smtp.exemplo.com');
  expect(screen.queryByLabelText('Nova senha SMTP')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  expect(requests).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Confirmar alteração' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Configuração salva'));
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(screen.queryByText('Configuração salva. Os próximos envios usarão os novos dados.')).toBeNull();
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

test('teste exige confirmação, usa somente configuração salva e aguarda aceite sem duplicar envio', async () => {
  let complete!: (response: Response) => void;
  const requests = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') return new Promise<Response>((resolve) => { complete = resolve; });
    return Promise.resolve(Response.json(config));
  });
  vi.stubGlobal('fetch', requests);
  const user = userEvent.setup();
  render(<ToastProvider><SmtpConfigurationScreen /></ToastProvider>);
  const recipient = await screen.findByRole('textbox', { name: 'E-mail destinatário do teste' });
  await user.type(recipient, 'destino@empresa.test');
  await user.click(screen.getByRole('button', { name: 'Enviar e-mail de teste' }));
  expect(requests).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('dialog').textContent).toContain('destino@empresa.test');
  const confirmation = screen.getByRole('button', { name: 'Confirmar envio de teste' });
  await user.click(confirmation); await user.click(confirmation);
  expect(requests).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/O servidor SMTP aceitou/)).toBeNull();
  expect((recipient as HTMLInputElement).disabled).toBe(true);
  expect(String(requests.mock.calls[1]?.[0])).toBe('/api/super-admin/configuracao-smtp/teste');
  expect(JSON.parse(String(requests.mock.calls[1]?.[1]?.body))).toEqual({ destinatario: 'destino@empresa.test', versao: 1 });
  complete(Response.json({ estado: 'ACEITO_SMTP' }));
  expect((await screen.findByRole('status')).textContent).toContain('não garante a entrega final');
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(screen.queryByText(/O servidor SMTP aceitou o e-mail de teste/)).toBeNull();
});

test('teste preserva destinatário ao atingir limite e bloqueia configuração com alterações não salvas', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'POST' ? new Response(null, { status: 429 }) : Response.json(config)));
  const user = userEvent.setup(); render(<ToastProvider><SmtpConfigurationScreen /></ToastProvider>);
  const recipient = await screen.findByRole('textbox', { name: 'E-mail destinatário do teste' });
  await user.type(recipient, 'destino@empresa.test');
  await user.click(screen.getByRole('button', { name: 'Enviar e-mail de teste' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar envio de teste' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Limite de testes atingido');
  expect((recipient as HTMLInputElement).value).toBe('destino@empresa.test');
  await user.type(screen.getByRole('textbox', { name: 'Servidor SMTP' }), 'novo');
  expect((screen.getByRole('button', { name: 'Enviar e-mail de teste' }) as HTMLButtonElement).disabled).toBe(true);
});

test('conflito mantém valores editados e oferece recarregamento', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'POST' ? new Response(null, { status: 409 }) : Response.json(config)));
  const user = userEvent.setup();
  render(<ToastProvider><SmtpConfigurationScreen /></ToastProvider>);
  const host = await screen.findByRole('textbox', { name: 'Servidor SMTP' });
  await user.clear(host); await user.type(host, 'smtp.exemplo.com');
  await user.click(screen.getByRole('button', { name: 'Salvar configuração' }));
  await user.click(screen.getByRole('button', { name: 'Confirmar alteração' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Outro Super Admin');
  expect((host as HTMLInputElement).value).toBe('smtp.exemplo.com');
  await user.click(screen.getByRole('button', { name: 'Recarregar configuração' }));
  expect((await screen.findByRole('textbox', { name: 'Servidor SMTP' }) as HTMLInputElement).value).toBe('127.0.0.1');
});
