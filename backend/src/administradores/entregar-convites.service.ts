import { createHash, randomBytes } from 'node:crypto';
import { AdministradoresRepository } from './administradores.repository.js';
import { ConviteEmailGateway } from './smtp.gateway.js';

export class EntregarConvitesService {
  constructor(
    private readonly repository: AdministradoresRepository,
    private readonly email: ConviteEmailGateway,
    private readonly activationUrl: string,
  ) {}
  async executar(): Promise<'VAZIO' | 'ENVIADO' | 'PENDENTE'> {
    const token = randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    const entrega = await this.repository.obterEntrega(hash);
    if (!entrega) return 'VAZIO';
    const url = new URL(this.activationUrl);
    // Fragments are not sent to web servers or included in HTTP access logs.
    url.hash = new URLSearchParams({ token }).toString();
    try {
      await this.email.enviar(entrega.email, url.toString());
    } catch {
      await this.repository.concluirEntrega(entrega, false);
      return 'PENDENTE';
    }
    return (await this.repository.concluirEntrega(entrega, true))
      ? 'ENVIADO'
      : 'PENDENTE';
  }
}
