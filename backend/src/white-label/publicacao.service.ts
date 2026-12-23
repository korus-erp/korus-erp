import { Injectable } from '@nestjs/common';
import type { TenantReadAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import type { TipoMidia } from './midia.js';
import { PublicacaoRepository } from './publicacao.repository.js';
import { TemaInvalidoError, temaPadrao, validarPublicacao, validarRascunho } from './tema.js';
import type { RegistroMidia, RegistroPublicacao } from './white-label.repository.js';
import { WhiteLabelStorage } from './white-label.storage.js';

export function projetarPublicacao(registro: RegistroPublicacao | null) {
  if (!registro || !registro.tema || typeof registro.tema !== 'object' ||
      !Object.keys(temaPadrao).every((campo) => Object.hasOwn(registro.tema as object, campo))) return null;
  try {
    const tema = validarRascunho(registro.tema);
    return {
      versao: registro.versao, tema, tokens: validarPublicacao(tema),
      temLogo: registro.temLogo, temFavicon: registro.temFavicon === true,
    };
  } catch (erro) {
    if (erro instanceof TemaInvalidoError) return null;
    throw erro;
  }
}

export function versaoDaMidia(valor: unknown) {
  if (typeof valor !== 'string' || !/^[1-9]\d{0,9}$/.test(valor) || Number(valor) > 2147483647) {
    throw new ApplicationError('NOT_FOUND', 'Mídia publicada indisponível.');
  }
  return Number(valor);
}

@Injectable()
export class PublicacaoService {
  constructor(private readonly repository: PublicacaoRepository, private readonly storage: WhiteLabelStorage) {}

  async consultar(contexto: TenantReadAuthorizationContext) {
    return projetarPublicacao(await this.repository.porSessao(contexto));
  }

  abrir(contexto: TenantReadAuthorizationContext, empresaEsperada: unknown, tipo: TipoMidia, versao: number) {
    if (empresaEsperada !== contexto.empresaId) {
      throw new ApplicationError('NOT_FOUND', 'Mídia publicada indisponível.');
    }
    return this.entregar(this.repository.porSessao(contexto, tipo, versao));
  }

  abrirPorLink(hash: string, versao: number) {
    return this.entregar(this.repository.logoPorLink(hash, versao));
  }

  private async entregar(pendente: Promise<RegistroMidia | null>) {
    const midia = await pendente;
    if (!midia) throw new ApplicationError('NOT_FOUND', 'Mídia publicada indisponível.');
    const stream = await this.storage.ler(midia);
    return { midia, stream };
  }
}
