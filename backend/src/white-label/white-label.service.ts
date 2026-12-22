import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { assertGlobalAuthorization } from '../authorization/assert-global-authorization.js';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { validarMidia, type TipoMidia } from './midia.js';
import { TemaInvalidoError, temaPadrao, tokensDoTema, validarPublicacao, validarRascunho } from './tema.js';
import {
  WhiteLabelRepository, type RegistroMidia, type RegistroTema, type WhiteLabelTransaction,
} from './white-label.repository.js';
import { WhiteLabelStorage } from './white-label.storage.js';

const inicial: RegistroTema = {
  revisao: 0, rascunho: temaPadrao, publicado: null, versaoPublicada: null,
  logoRascunhoId: null, faviconRascunhoId: null, logoPublicadoId: null, faviconPublicadoId: null,
};

function revisaoValida(valor: unknown): number {
  if (typeof valor !== 'number' || !Number.isSafeInteger(valor) || valor < 0 || valor >= 2_147_483_647) {
    throw new TemaInvalidoError('Informe a revisão atual do rascunho.');
  }
  return valor;
}

function corpo(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TemaInvalidoError('Informe a revisão e os campos do tema.');
  }
  const { revisao, ...campos } = input as Record<string, unknown>;
  return { revisao: revisaoValida(revisao), campos };
}

function dadosAuditaveis(tema: RegistroTema) {
  return {
    revisao: tema.revisao, versaoPublicada: tema.versaoPublicada,
    logoRascunhoId: tema.logoRascunhoId, faviconRascunhoId: tema.faviconRascunhoId,
    logoPublicadoId: tema.logoPublicadoId, faviconPublicadoId: tema.faviconPublicadoId,
    cores: { primaria: tema.rascunho.primaria, secundaria: tema.rascunho.secundaria },
    estilos: { cabecalho: tema.rascunho.cabecalho, cantos: tema.rascunho.cantos },
  };
}

function consulta(tema: RegistroTema, habilitado: boolean, nomeEmpresa: string) {
  return {
    nomeEmpresa, habilitado, revisao: tema.revisao, rascunho: tema.rascunho,
    temLogo: tema.logoRascunhoId !== null, temFavicon: tema.faviconRascunhoId !== null,
    publicada: tema.publicado ? {
      tema: tema.publicado, versao: tema.versaoPublicada,
      temLogo: tema.logoPublicadoId !== null, temFavicon: tema.faviconPublicadoId !== null,
    } : null,
  };
}

@Injectable()
export class WhiteLabelService {
  constructor(private readonly repositorio: WhiteLabelRepository, private readonly storage: WhiteLabelStorage) {}

  private transacao<T>(
    contexto: GlobalAuthorizationContext, empresaId: string, bloquear: boolean,
    operacao: (tx: WhiteLabelTransaction) => Promise<T>,
  ) {
    assertGlobalAuthorization(contexto);
    if (!isValidUuid(empresaId)) throw new TemaInvalidoError('Identificador da empresa inválido.');
    return this.repositorio.transacao(contexto, empresaId.toLowerCase(), bloquear, operacao);
  }

  private async rascunho(tx: WhiteLabelTransaction, revisao?: number) {
    if (!(await tx.habilitado())) {
      throw new ApplicationError('MODULE_DISABLED', 'White-label desabilitado para a empresa.');
    }
    const tema = (await tx.tema()) ?? inicial;
    if (revisao !== undefined && tema.revisao !== revisao) {
      throw new ApplicationError('CONFLICT', 'O rascunho foi alterado. Atualize para revisar as mudanças.');
    }
    return tema;
  }

  private async gravar(
    tx: WhiteLabelTransaction, contexto: GlobalAuthorizationContext, empresaId: string,
    antes: RegistroTema, depois: RegistroTema, acao: string,
  ) {
    await tx.salvar(depois);
    await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: contexto.usuarioId },
      acao, entidade: 'EMPRESA', entidadeId: empresaId.toLowerCase(), resultado: 'SUCESSO',
      escopo: 'ADMINISTRATIVO', empresaId: empresaId.toLowerCase(), filialId: null,
      antes: dadosAuditaveis(antes),
      depois: {
        ...dadosAuditaveis(depois),
        ...(antes.rascunho.nome !== depois.rascunho.nome && { nomeExibicaoAlterado: true }),
      },
    });
    return consulta(depois, true, tx.nomeEmpresa);
  }

  consultar(contexto: GlobalAuthorizationContext, empresaId: string) {
    return this.transacao(contexto, empresaId, false, async (tx) =>
      consulta((await tx.tema()) ?? inicial, await tx.habilitado(), tx.nomeEmpresa));
  }

  editar(contexto: GlobalAuthorizationContext, empresaId: string, input: unknown) {
    const { revisao, campos } = corpo(input);
    if (!Object.keys(campos).length) throw new TemaInvalidoError('Informe um campo para editar.');
    return this.transacao(contexto, empresaId, true, async (tx) => {
      const antes = await this.rascunho(tx, revisao);
      const rascunho = validarRascunho(campos, antes.rascunho);
      return this.gravar(tx, contexto, empresaId, antes, {
        ...antes, rascunho, revisao: antes.revisao + 1,
      }, 'WHITE_LABEL_EDITAR');
    });
  }

  preview(contexto: GlobalAuthorizationContext, empresaId: string) {
    return this.transacao(contexto, empresaId, false, async (tx) => {
      const tema = await this.rascunho(tx);
      let contrasteValido = true;
      try {
        validarPublicacao(tema.rascunho);
      } catch (erro) {
        if (!(erro instanceof TemaInvalidoError)) throw erro;
        contrasteValido = false;
      }
      return {
        revisao: tema.revisao, tema: tema.rascunho,
        tokens: tokensDoTema(tema.rascunho), contrasteValido,
        temLogo: tema.logoRascunhoId !== null, temFavicon: tema.faviconRascunhoId !== null,
      };
    });
  }

  async publicar(contexto: GlobalAuthorizationContext, empresaId: string, input: unknown) {
    const { revisao, campos } = corpo(input);
    if (Object.keys(campos).length) throw new TemaInvalidoError('Informe somente a revisão a publicar.');
    const midias = await this.transacao(contexto, empresaId, false, async (tx) => {
      const tema = await this.rascunho(tx, revisao);
      validarPublicacao(tema.rascunho);
      const ids = [tema.logoRascunhoId, tema.faviconRascunhoId];
      return Promise.all(ids.flatMap((id) => id ? [this.midiaAtiva(tx, id)] : []));
    });
    await Promise.all(midias.map((midia) => this.storage.verificar(midia)));
    return this.transacao(contexto, empresaId, true, async (tx) => {
      const antes = await this.rascunho(tx, revisao);
      const proxima = antes.revisao + 1;
      return this.gravar(tx, contexto, empresaId, antes, {
        ...antes, revisao: proxima, versaoPublicada: proxima, publicado: antes.rascunho,
        logoPublicadoId: antes.logoRascunhoId, faviconPublicadoId: antes.faviconRascunhoId,
      }, 'WHITE_LABEL_PUBLICAR');
    });
  }

  async enviarMidia(
    contexto: GlobalAuthorizationContext, empresaId: string, tipo: TipoMidia,
    revisaoInformada: number, bytes: Buffer, mime: string,
  ) {
    const revisao = revisaoValida(revisaoInformada);
    await this.transacao(contexto, empresaId, false, (tx) => this.rascunho(tx, revisao));
    const media = await validarMidia(tipo, bytes, mime);
    const id = randomUUID();
    const objeto: RegistroMidia = {
      id, tipo, mime: media.mime, tamanho: media.dados.length,
      chaveObjeto: `white-label/${empresaId.toLowerCase()}/${id}`, etag: null,
    };
    await this.transacao(contexto, empresaId, true, async (tx) => {
      await this.rascunho(tx, revisao);
      await tx.reservar(objeto);
    });
    const etag = await this.storage.gravar(objeto, media.dados);
    await this.storage.verificar({ ...objeto, etag });
    return this.transacao(contexto, empresaId, true, async (tx) => {
      const antes = await this.rascunho(tx, revisao);
      await tx.confirmar(id, etag);
      const depois = { ...antes, revisao: antes.revisao + 1 };
      if (tipo === 'logo') depois.logoRascunhoId = id;
      else depois.faviconRascunhoId = id;
      return this.gravar(tx, contexto, empresaId, antes, depois, 'WHITE_LABEL_ATUALIZAR_MIDIA');
    });
  }

  async abrirPrevia(contexto: GlobalAuthorizationContext, empresaId: string, tipo: TipoMidia, revisao: number) {
    const midia = await this.transacao(contexto, empresaId, false, async (tx) => {
      const tema = await this.rascunho(tx, revisaoValida(revisao));
      const id = tipo === 'logo' ? tema.logoRascunhoId : tema.faviconRascunhoId;
      if (!id) throw new ApplicationError('NOT_FOUND', 'Imagem de prévia indisponível.');
      return this.midiaAtiva(tx, id);
    });
    return { midia, stream: await this.storage.ler(midia) };
  }

  private async midiaAtiva(tx: WhiteLabelTransaction, id: string) {
    const midia = await tx.midia(id);
    if (!midia?.etag) throw new ApplicationError('NOT_FOUND', 'Imagem do tema indisponível.');
    return midia;
  }

}
