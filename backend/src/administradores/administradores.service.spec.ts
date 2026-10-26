import { randomUUID } from 'node:crypto';
import { AdministradoresService } from './administradores.service.js';
import type { AdministradoresRepository } from './administradores.repository.js';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { EntregarConvitesService } from './entregar-convites.service.js';
import { SmtpConfig } from './smtp.gateway.js';
import { ProcessarConvitesService } from './processar-convites.service.js';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';

const context: GlobalAuthorizationContext = {
  scope: 'GLOBAL',
  perfil: 'SUPER_ADMIN',
  usuarioId: randomUUID(),
  state: { usuario: 'ATIVA', empresa: null, filial: null },
};
function setup() {
  const repository = {
    listar: vi.fn(),
    consultar: vi.fn(),
    consultarConvite: vi.fn(),
    criar: vi.fn(),
    solicitar: vi.fn(),
    reservarTentativa: vi.fn().mockResolvedValue(true),
    validarConvite: vi.fn().mockResolvedValue(true),
    ativar: vi.fn().mockResolvedValue(true),
    obterEntrega: vi.fn(),
    concluirEntrega: vi.fn().mockResolvedValue(true),
  } satisfies AdministradoresRepository;
  const processador = new ProcessarConvitesService(repository,
    new SmtpConfigurationService({ read: vi.fn(), save: vi.fn() }));
  const despertar = vi.spyOn(processador, 'despertar').mockImplementation(() => {});
  return { repository, despertar, service: new AdministradoresService(repository, processador) };
}

describe('contratos de administrador e ativação', () => {
  it('inicia entrega somente depois de confirmar a solicitação autorizada', async () => {
    const { service, repository, despertar } = setup();
    const id = randomUUID();
    repository.solicitar.mockImplementation(async () => {
      expect(despertar).not.toHaveBeenCalled();
    });
    expect(await service.solicitar(context, id)).toEqual({ estado: 'SOLICITADO' });
    expect(repository.solicitar).toHaveBeenCalledWith(context, id);
    expect(despertar).toHaveBeenCalledTimes(1);
    repository.solicitar.mockRejectedValue(new Error('rollback'));
    await expect(service.solicitar(context, id)).rejects.toThrow('rollback');
    expect(despertar).toHaveBeenCalledTimes(1);
    await expect(service.solicitar({ ...context, perfil: 'ADMINISTRADOR' } as unknown as GlobalAuthorizationContext, id)).rejects.toMatchObject({ category: 'AUTHORIZATION' });
    expect(repository.solicitar).toHaveBeenCalledTimes(2);
  });
  it('limita a consulta ao contexto global ativo e aos UUIDs válidos', () => {
    const { service, repository } = setup();
    const empresaId = randomUUID();
    const usuarioId = randomUUID();
    for (const invalid of [
      { ...context, perfil: 'ADMINISTRADOR' },
      { ...context, state: { ...context.state, usuario: 'BLOQUEADA' } },
      { ...context, scope: 'FILIAL' },
    ]) {
      expect(() =>
        service.listar(invalid as GlobalAuthorizationContext, empresaId, {}),
      ).toThrow();
      expect(() =>
        service.consultar(
          invalid as GlobalAuthorizationContext,
          empresaId,
          usuarioId,
        ),
      ).toThrow();
    }
    expect(() => service.listar(context, 'inválido', {})).toThrow();
    expect(() => service.consultar(context, empresaId, 'inválido')).toThrow();
    expect(repository.listar).not.toHaveBeenCalled();
    expect(repository.consultar).not.toHaveBeenCalled();
    expect(() => service.consultarConvite(context, empresaId, 'inválido')).toThrow();
    expect(repository.consultarConvite).not.toHaveBeenCalled();
  });
  it('consulta somente o estado de convite do administrador da empresa autorizada', async () => {
    const { service, repository } = setup();
    const empresaId = randomUUID();
    const usuarioId = randomUUID();
    repository.consultarConvite.mockResolvedValue({ estado: null, podeSolicitar: true });
    expect(await service.consultarConvite(context, empresaId, usuarioId)).toEqual({
      estado: null, podeSolicitar: true,
    });
    expect(repository.consultarConvite).toHaveBeenCalledWith(context, empresaId, usuarioId);
    expect(() => service.consultarConvite({ ...context, perfil: 'ADMINISTRADOR' } as unknown as GlobalAuthorizationContext, empresaId, usuarioId)).toThrow();
    expect(repository.consultarConvite).toHaveBeenCalledTimes(1);
  });
  it('normaliza paginação e rejeita parâmetros desconhecidos ou fora do limite', async () => {
    const { service, repository } = setup();
    const empresaId = randomUUID();
    await service.listar(context, empresaId, {});
    await service.listar(context, empresaId, {
      pagina: '100000',
      limite: '100',
    });
    expect(repository.listar).toHaveBeenNthCalledWith(
      1,
      context,
      empresaId,
      1,
      20,
    );
    expect(repository.listar).toHaveBeenNthCalledWith(
      2,
      context,
      empresaId,
      100000,
      100,
    );
    for (const query of [
      null,
      [],
      { pagina: '0' },
      { pagina: '100001' },
      { pagina: '1.5' },
      { pagina: '-1' },
      { pagina: '01' },
      { pagina: ['1', '2'] },
      { limite: '0' },
      { limite: '101' },
      { limite: 'NaN' },
      { limite: 10 },
      { perfil: 'SUPER_ADMIN' },
    ]) {
      expect(() => service.listar(context, empresaId, query)).toThrow();
    }
    expect(repository.listar).toHaveBeenCalledTimes(2);
  });
  it('consulta convite por hash sem definir senha nem consumir token', async () => {
    const { service, repository } = setup();
    expect(
      await service.validarConvite({ token: 'a'.repeat(43) }, '127.0.0.1'),
    ).toEqual({ estado: 'VALIDO' });
    expect(repository.validarConvite.mock.calls[0][0]).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(repository.ativar).not.toHaveBeenCalled();
    repository.validarConvite.mockResolvedValue(false);
    await expect(
      service.validarConvite({ token: 'a'.repeat(43) }, '127.0.0.1'),
    ).rejects.toMatchObject({ category: 'VALIDATION' });
  });
  it.each([
    null,
    [],
    {},
    { token: 'curto' },
    { token: 'a'.repeat(43), senha: 'extra' },
  ])('rejeita consulta inválida %j sem ler convite', async (input) => {
    const { service, repository } = setup();
    await expect(
      service.validarConvite(input, '127.0.0.1'),
    ).rejects.toMatchObject({ category: 'VALIDATION' });
    expect(repository.validarConvite).not.toHaveBeenCalled();
  });
  it('limita consultas em janela separada da ativação, antes de ler o convite', async () => {
    const { service, repository } = setup();
    await service.validarConvite({ token: 'a'.repeat(43) }, '127.0.0.1');
    const consultaHash = repository.reservarTentativa.mock.calls[0][0];
    await service.ativar(
      { token: 'a'.repeat(43), senha: 'senha-longa-teste123' },
      '127.0.0.1',
    );
    expect(repository.reservarTentativa.mock.calls[1][0]).not.toBe(
      consultaHash,
    );
    repository.validarConvite.mockClear();
    repository.reservarTentativa.mockResolvedValue(false);
    await expect(service.validarConvite({}, '127.0.0.1')).rejects.toMatchObject(
      { status: 429 },
    );
    expect(repository.validarConvite).not.toHaveBeenCalled();
  });
  it.each([
    null,
    [],
    { nome: '', email: 'admin@empresa.test' },
    { nome: 'Admin', email: 'invalido' },
    { nome: 'Admin', email: 'admin@empresa.test', habilitada: true },
    { nome: 'Admin', email: 'admin@empresa.test\r\nBCC: outro' },
  ])('rejeita cadastro inválido %j', async (input) => {
    const { service, repository } = setup();
    expect(() => service.criar(context, randomUUID(), input)).toThrow();
    expect(repository.criar).not.toHaveBeenCalled();
  });
  it('valida identificador e normaliza nome e e-mail sem tocar senha', async () => {
    const { service, repository } = setup();
    const empresa = randomUUID();
    await service.criar(context, empresa, {
      nome: ' Admin ',
      email: 'Pessoa@Empresa.test ',
    });
    expect(repository.criar).toHaveBeenCalledWith(context, empresa, {
      nome: 'Admin',
      email: 'Pessoa@Empresa.test',
    });
    expect(() =>
      service.criar(context, 'outro', { nome: 'Admin', email: 'a@b.test' }),
    ).toThrow();
  });
  it.each([
    null,
    [],
    { token: 'abc', senha: 'senha-longa-de-teste' },
    { token: 'a'.repeat(43), senha: 'curta' },
    { token: 'a'.repeat(43), senha: 'a'.repeat(129) },
    { token: 'a'.repeat(43), senha: 'abcde12' },
    { token: 'a'.repeat(43), senha: 'a'.repeat(36) + '1' },
    { token: 'a'.repeat(43), senha: 'somenteletras' },
    { token: 'a'.repeat(43), senha: '12345678' },
    {
      token: 'a'.repeat(43),
      senha: 'senha-longa-de-teste',
      usuarioId: randomUUID(),
    },
  ])(
    'rejeita ativação inválida %j antes de persistir credencial',
    async (input) => {
      const { service, repository } = setup();
      await expect(service.ativar(input, '127.0.0.1')).rejects.toMatchObject({
        category: 'VALIDATION',
      });
      expect(repository.ativar).not.toHaveBeenCalled();
    },
  );
  it('limita tentativas antes do hash de senha e não envia IP bruto ao banco', async () => {
    const { service, repository } = setup();
    repository.reservarTentativa.mockResolvedValue(false);
    await expect(service.ativar({}, '127.0.0.1')).rejects.toMatchObject({
      status: 429,
    });
    expect(repository.reservarTentativa.mock.calls[0][0]).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(repository.ativar).not.toHaveBeenCalled();
  });
});

describe('política de senha de ativação', () => {
  it.each(['abcdefg1', 'a'.repeat(35) + '1', 'senha!12', 'áéíóúç12'])(
    'aceita senha válida de 8–36 caracteres com letras e números %s',
    async (senha) => {
      const { service, repository } = setup();
      expect(
        await service.ativar({ token: 'a'.repeat(43), senha }, '127.0.0.1'),
      ).toEqual({ estado: 'ATIVA' });
      expect(repository.ativar.mock.calls[0][1]).toMatch(/^scrypt\$/);
    },
  );
});

describe('entrega recuperável de convite', () => {
  it('mantém envio pendente quando SMTP falha e não repassa segredo em erro', async () => {
    const { repository } = setup();
    const entrega = {
      usuarioId: randomUUID(),
      tentativaId: randomUUID(),
      email: 'admin@empresa.test',
    };
    repository.obterEntrega.mockResolvedValue(entrega);
    const email = {
      enviar: vi.fn().mockRejectedValue(new Error('senha/token privados')),
    };
    const worker = new EntregarConvitesService(
      repository,
      email,
      'https://app.example.test/ativar',
    );
    expect(await worker.executar()).toBe('PENDENTE');
    expect(repository.concluirEntrega).toHaveBeenCalledWith(entrega, false);
  });
  it('envia token aleatório em fragmento e só confirma depois do aceite SMTP', async () => {
    const { repository } = setup();
    const entrega = {
      usuarioId: randomUUID(),
      tentativaId: randomUUID(),
      email: 'admin@empresa.test',
    };
    repository.obterEntrega.mockResolvedValue(entrega);
    const email = {
      enviar: vi.fn(async (_email: string, _link: string) => {
        expect(repository.concluirEntrega).not.toHaveBeenCalled();
      }),
    };
    const worker = new EntregarConvitesService(
      repository,
      email,
      'https://app.example.test/ativar',
    );
    expect(await worker.executar()).toBe('ENVIADO');
    const link = email.enviar.mock.calls[0];
    const url = new URL(link[1]);
    expect(url.search).toBe('');
    expect(url.hash).toMatch(/^#token=[A-Za-z0-9_-]{43}$/);
    expect(repository.obterEntrega.mock.calls[0][0]).toMatch(/^[a-f0-9]{64}$/);
    expect(repository.concluirEntrega).toHaveBeenCalledWith(entrega, true);
  });
  it('não transforma falha de confirmação no banco em sucesso', async () => {
    const { repository } = setup();
    repository.obterEntrega.mockResolvedValue({
      usuarioId: randomUUID(),
      tentativaId: randomUUID(),
      email: 'admin@empresa.test',
    });
    repository.concluirEntrega.mockRejectedValue(
      new Error('banco indisponível'),
    );
    const worker = new EntregarConvitesService(
      repository,
      { enviar: vi.fn().mockResolvedValue(undefined) },
      'https://app.example.test/ativar',
    );
    await expect(worker.executar()).rejects.toThrow('banco indisponível');
    expect(repository.concluirEntrega).toHaveBeenCalledTimes(1);
    expect(repository.concluirEntrega.mock.calls[0][1]).toBe(true);
  });
});

describe('configuração SMTP e link', () => {
  const config = {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1025',
    SMTP_FROM: 'convites@korus.local',
    CONVITE_ACTIVATION_URL: 'http://localhost:3000/ativar',
  };
  it('permite caixa local sem TLS e exige TLS e HTTPS em produção', () => {
    expect(new SmtpConfig(config).requireTLS).toBe(false);
    expect(
      () => new SmtpConfig({ ...config, NODE_ENV: 'production' }),
    ).toThrow();
    expect(
      new SmtpConfig({
        ...config,
        NODE_ENV: 'production',
        CONVITE_ACTIVATION_URL: 'https://app.example.test/ativar',
      }).requireTLS,
    ).toBe(true);
    expect(
      new SmtpConfig({ ...config, SMTP_HOST: 'smtp.example.test' }).requireTLS,
    ).toBe(true);
  });
  it.each([
    { SMTP_PORT: '0' },
    { SMTP_SECURE: 'yes' },
    { SMTP_USER: 'usuario' },
    { SMTP_FROM: 'a@b.test\r\nBCC: c@d.test' },
    { CONVITE_ACTIVATION_URL: 'https://user:pass@example.test/' },
    { CONVITE_ACTIVATION_URL: 'https://example.test/?token=segredo' },
    { CONVITE_ACTIVATION_URL: 'http://externo.example.test/ativar' },
  ])('rejeita configuração insegura %j', (patch) => {
    expect(() => new SmtpConfig({ ...config, ...patch })).toThrow();
  });
});
