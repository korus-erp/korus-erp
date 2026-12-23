import type { AuditRepository } from '../audit/audit.repository.js';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import type { MimeMarca, TipoMidia } from './midia.js';
import type { TemaVisual } from './tema.js';

export interface RegistroTema {
  revisao: number;
  rascunho: TemaVisual;
  versaoPublicada: number | null;
  publicado: TemaVisual | null;
  logoRascunhoId: string | null;
  faviconRascunhoId: string | null;
  logoPublicadoId: string | null;
  faviconPublicadoId: string | null;
}

export interface RegistroMidia {
  id: string;
  tipo: TipoMidia;
  mime: MimeMarca;
  tamanho: number;
  chaveObjeto: string;
  etag: string | null;
}

export interface RegistroPublicacao {
  versao: number;
  tema: unknown;
  temLogo: boolean;
  temFavicon?: boolean;
}

export interface WhiteLabelTransaction {
  readonly auditoria: AuditRepository;
  readonly nomeEmpresa: string;
  habilitado(): Promise<boolean>;
  tema(): Promise<RegistroTema | null>;
  salvar(tema: RegistroTema): Promise<void>;
  midia(id: string): Promise<RegistroMidia | null>;
  reservar(midia: RegistroMidia): Promise<void>;
  confirmar(id: string, etag: string): Promise<void>;
}

export abstract class WhiteLabelRepository {
  abstract transacao<T>(
    contexto: GlobalAuthorizationContext,
    empresaId: string,
    bloquear: boolean,
    operacao: (tx: WhiteLabelTransaction) => Promise<T>,
  ): Promise<T>;
}
