import { Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { Socket } from 'node:net';
import type { SmtpConfig } from '../administradores/smtp.gateway.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { resolveSmtpDestination } from './smtp-destination.js';

@Injectable()
export class SmtpTransport {
  async enviar(config: SmtpConfig, destinatario: string, mensagem: { subject: string; text: string }): Promise<void> {
    try {
      const host = await resolveSmtpDestination(config.host, config.port);
      // close() do transport simples não cancela um envio. Reter o socket TCP
      // permite encerrá-lo também durante STARTTLS/TLS, sem acessar internals.
      const socket = new Socket();
      socket.on('error', () => {});
      const transport = nodemailer.createTransport({
        host, socket, port: config.port, secure: config.secure, requireTLS: config.requireTLS,
        auth: config.auth, tls: { servername: config.host, rejectUnauthorized: true },
        connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 10_000, dnsTimeout: 10_000,
        logger: false, debug: false, disableFileAccess: true, disableUrlAccess: true,
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([
          transport.sendMail({ from: config.from, to: { name: "", address: destinatario }, ...mensagem }),
          new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error()), 30_000); timer.unref(); }),
        ]);
        if (!result.accepted.includes(destinatario) || result.rejected.length) throw new Error();
      } finally { clearTimeout(timer); socket.destroy(); transport.close(); }
    } catch {
      throw new ApplicationError('INTERNAL', 'O servidor SMTP não confirmou o envio.');
    }
  }
}
