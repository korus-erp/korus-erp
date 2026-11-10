export type EntregaRecuperacao = {
  usuarioId: string;
  email: string;
  tentativaId: string;
};

export abstract class RecuperacaoRepository {
  abstract limitar(chaveHash: string): Promise<boolean>;
  abstract solicitar(email: string): Promise<void>;
  abstract reservar(tokenHash: string): Promise<EntregaRecuperacao | null>;
  abstract concluir(
    entrega: EntregaRecuperacao,
    enviado: boolean,
  ): Promise<boolean>;
  abstract redefinir(tokenHash: string, senhaHash: string): Promise<boolean>;
}
