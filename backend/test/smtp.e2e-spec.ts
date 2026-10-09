import { createServer, type Server, type Socket } from 'node:net';
import {
  SmtpConfig,
  SmtpConviteEmailGateway,
} from '../src/administradores/smtp.gateway.js';

// Local protocol fixture: exercises Nodemailer's real TCP SMTP transport.
// This is not proof of delivery by an external/production provider.
describe('transporte SMTP sobre TCP local', () => {
  let server: Server;
  let port: number;
  let received: string;
  let accept: boolean;
  const sockets = new Set<Socket>();
  beforeEach(async () => {
    received = '';
    accept = true;
    server = createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.write('220 local.test ESMTP\r\n');
      let buffer = '',
        data = false;
      socket.on('data', (chunk) => {
        buffer += chunk.toString();
        while (buffer.includes('\r\n')) {
          const end = buffer.indexOf('\r\n');
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (data) {
            if (line === '.') {
              data = false;
              socket.write(
                accept ? '250 queued\r\n' : '451 temporary failure\r\n',
              );
            } else received += `${line}\r\n`;
          } else if (line.startsWith('EHLO'))
            socket.write('250-local.test\r\n250 8BITMIME\r\n');
          else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO'))
            socket.write('250 ok\r\n');
          else if (line === 'DATA') {
            data = true;
            socket.write('354 send data\r\n');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Porta local obrigatória.');
    port = address.port;
  });
  afterEach(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  function gateway() {
    return new SmtpConviteEmailGateway(
      new SmtpConfig({
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(port),
        SMTP_FROM: 'convites@korus.local',
        CONVITE_ACTIVATION_URL: 'http://localhost:3000/ativar',
      }),
    );
  }
  it('aguarda aceite SMTP após DATA e envia link ao destinatário', async () => {
    await expect(
      gateway().enviar(
        'admin@empresa.test',
        'http://localhost:3000/ativar#token=abc',
      ),
    ).resolves.toBeUndefined();
    expect(received).toContain('To: admin@empresa.test');
    // The non-ASCII body is quoted-printable encoded on the SMTP wire.
    expect(received).toContain('token=3Dabc');
  });
  it('rejeita falha após DATA sem serializar conteúdo da resposta SMTP', async () => {
    accept = false;
    await expect(
      gateway().enviar(
        'admin@empresa.test',
        'http://localhost:3000/ativar#token=segredo',
      ),
    ).rejects.toMatchObject({
      category: 'INTERNAL',
      message: 'O servidor SMTP não confirmou o envio.',
    });
  });
});
