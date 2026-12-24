"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageTitle } from "@/components/ui/page-title";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { estiloDaPrevia, type TemaWhiteLabel } from "@/config/white-label";
import {
  LIMITE_NOME_EXIBICAO, nomeExibicaoValido,
  type ConfiguracaoWhiteLabel, type PreviaWhiteLabel,
} from "../model/white-label";
import { imagemDaPrevia, whiteLabel, WhiteLabelRequestError } from "../services/white-label-service";

const selectClass = "flex min-h-10 w-full cursor-pointer items-center rounded-control border border-line bg-surface pl-3 pr-8 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

function Previa({ id, dados }: { id: string; dados: PreviaWhiteLabel }) {
  const [secao, setSecao] = useState<"inicio" | "formulario">("formulario");
  const [enviado, setEnviado] = useState(false);
  const imagem = (tipo: "logo" | "favicon") => imagemDaPrevia(id, tipo, dados.revisao);
  const estilo = estiloDaPrevia(dados.tema, dados.tokens, dados.contrasteValido);
  return <Card className="space-y-4 p-5 sm:p-6">
    <h2 className="text-xl font-semibold">Prévia do rascunho</h2>
    {!dados.contrasteValido && <p className="text-sm text-danger" role="alert">
      A combinação atual de cores precisa de ajustes de contraste antes da publicação. A prévia usa cores legíveis nos controles.
    </p>}
    <div style={estilo}
      className="overflow-hidden rounded-[var(--wl-raio-card)] border border-line">
      <header className="space-y-3 bg-[var(--wl-cabecalho)] p-4 text-[var(--wl-texto-cabecalho)]">
        <div className="flex items-center gap-3">
          {dados.temLogo && <Image unoptimized src={imagem("logo")} alt="" width={100} height={40} className="h-10 w-auto max-w-24 shrink-0 object-contain" />}
          <span className="min-w-0 break-words font-semibold">{dados.tema.nome}</span>
          {dados.temFavicon && <Image unoptimized src={imagem("favicon")} alt="Favicon configurado" width={24} height={24} className="shrink-0" />}
        </div>
        <nav aria-label="Navegação da prévia" className="flex flex-wrap gap-2">
          <Button variant="ghost" aria-pressed={secao === "inicio"} onClick={() => setSecao("inicio")}
            className="rounded-[var(--wl-raio-controle)] text-inherit hover:bg-transparent hover:underline aria-pressed:underline focus-visible:ring-[var(--wl-foco-cabecalho)] focus-visible:ring-offset-[var(--wl-cabecalho)]">Início</Button>
          <Button variant="ghost" aria-pressed={secao === "formulario"} onClick={() => setSecao("formulario")}
            className="rounded-[var(--wl-raio-controle)] text-inherit hover:bg-transparent hover:underline aria-pressed:underline focus-visible:ring-[var(--wl-foco-cabecalho)] focus-visible:ring-offset-[var(--wl-cabecalho)]">Formulário</Button>
        </nav>
      </header>
      <div className="border-t border-line bg-white p-4 text-slate-950">
        {secao === "inicio" ? (
          <div className="rounded-[var(--wl-raio-card)] border border-line p-4">
            <h3 className="text-sm font-semibold">Página inicial</h3>
          </div>
        ) : (
          <form className="space-y-3 rounded-[var(--wl-raio-card)] border border-line p-4" onSubmit={(evento) => {
            evento.preventDefault();
            setEnviado(true);
          }}>
            <Label htmlFor="wl-exemplo">Campo de exemplo</Label>
            <Input id="wl-exemplo" style={{ borderColor: estilo["--wl-primaria-forte"] }}
              className="rounded-[var(--wl-raio-controle)] bg-white focus-visible:ring-[var(--wl-primaria-forte)] focus-visible:ring-offset-white" />
            <Button type="submit" className="rounded-[var(--wl-raio-controle)] border border-[var(--wl-primaria-forte)] bg-[var(--wl-primaria)] text-[var(--wl-texto-primario)] hover:bg-[var(--wl-primaria-forte)] focus-visible:ring-[var(--wl-primaria-forte)] focus-visible:ring-offset-white">Ação de exemplo</Button>
            {enviado && <p role="status" className="text-sm">Ação concluída na prévia.</p>}
          </form>
        )}
      </div>
    </div>
  </Card>;
}

export function WhiteLabelScreen({ empresaId }: { empresaId: string }) {
  const [dados, setDados] = useState<ConfiguracaoWhiteLabel>();
  const [tema, setTema] = useState<TemaWhiteLabel>();
  const [previa, setPrevia] = useState<PreviaWhiteLabel>();
  const [erro, setErro] = useState<string>();
  const [campoComErro, setCampoComErro] = useState<"logo" | "favicon" | "tema" | "nome">();
  const [feedback, setFeedback] = useState<string>();
  const [conflito, setConflito] = useState(false);
  const [confirmacao, setConfirmacao] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [carregar, setCarregar] = useState(0);
  const [logo, setLogo] = useState<File>();
  const [favicon, setFavicon] = useState<File>();
  const logoInput = useRef<HTMLInputElement>(null);
  const faviconInput = useRef<HTMLInputElement>(null);
  const nomeInput = useRef<HTMLInputElement>(null);
  const publicarTrigger = useRef<HTMLButtonElement>(null);
  const tituloRascunho = useRef<HTMLHeadingElement>(null);
  const trava = useRef(false);

  useEffect(() => {
    let ativo = true;
    whiteLabel.consultar(empresaId).then((config) => {
      if (!ativo) return;
      setDados(config);
      setTema(config.rascunho);
      setPrevia(undefined);
      setConflito(false);
    }).catch((e: unknown) => {
      if (ativo) setErro(e instanceof Error ? e.message : "Não foi possível carregar o tema.");
    }).finally(() => {
      if (ativo) setCarregando(false);
    });
    return () => { ativo = false; };
  }, [empresaId, carregar]);

  const alterado = JSON.stringify(tema) !== JSON.stringify(dados?.rascunho);

  async function operar(acao: () => Promise<void>, campo?: "logo" | "favicon" | "tema") {
    if (trava.current) return;
    trava.current = true;
    setOcupado(true);
    setErro(undefined);
    setCampoComErro(undefined);
    setFeedback(undefined);
    try {
      await acao();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
      if (e instanceof WhiteLabelRequestError && [400, 413, 415].includes(e.status)) setCampoComErro(campo);
      if (e instanceof WhiteLabelRequestError && e.status === 409) setConflito(true);
      if (e instanceof WhiteLabelRequestError && e.codigo === "MODULE_DISABLED") {
        setDados((anterior) => anterior && { ...anterior, habilitado: false });
        setPrevia(undefined);
      }
    } finally {
      trava.current = false;
      setOcupado(false);
    }
  }

  function recarregar() {
    setCarregando(true);
    setErro(undefined);
    setFeedback(undefined);
    setCarregar((n) => n + 1);
  }

  function mudar<K extends keyof TemaWhiteLabel>(campo: K, valor: TemaWhiteLabel[K]) {
    setTema((atual) => atual && { ...atual, [campo]: valor });
    if (campo === "nome" && campoComErro === "nome") {
      setCampoComErro(undefined);
      setErro(undefined);
    }
  }

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!dados || !tema || !alterado) return;
    if (!nomeExibicaoValido(tema.nome)) {
      setCampoComErro("nome");
      setFeedback(undefined);
      setErro(`Informe um nome de exibição de 1 a ${LIMITE_NOME_EXIBICAO} caracteres.`);
      nomeInput.current?.focus();
      return;
    }
    void operar(async () => {
      const nova = await whiteLabel.editar(empresaId, dados.revisao, tema);
      setDados(nova);
      setTema(nova.rascunho);
      setPrevia(undefined);
      setFeedback("Rascunho salvo.");
    }, "tema");
  }

  function enviar(tipo: "logo" | "favicon", arquivo: File | undefined) {
    if (!dados || !arquivo) return;
    void operar(async () => {
      const nova = await whiteLabel.enviar(empresaId, tipo, dados.revisao, arquivo);
      const input = tipo === "logo" ? logoInput.current : faviconInput.current;
      if (input) input.value = "";
      if (tipo === "logo") setLogo(undefined);
      else setFavicon(undefined);
      setDados(nova);
      setPrevia(undefined);
      setFeedback(tipo === "logo" ? "Logo salvo no rascunho." : "Favicon salvo no rascunho.");
    }, tipo);
  }

  function alterarConfirmacao(aberta: boolean) {
    if (trava.current) return;
    if (!aberta) {
      setConfirmacao(false);
      return;
    }
    if (!dados?.habilitado || alterado) return;

    void operar(async () => {
      const resultado = await whiteLabel.previa(empresaId);
      if (resultado.revisao !== dados.revisao) {
        setConflito(true);
        setErro("O rascunho foi alterado. Recarregue a versão atual antes de continuar.");
        tituloRascunho.current?.focus();
        return;
      }
      if (!resultado.contrasteValido) {
        setCampoComErro("tema");
        setErro("A combinação atual de cores precisa de ajustes de contraste antes da publicação.");
        tituloRascunho.current?.focus();
        return;
      }
      setConfirmacao(true);
    }, "tema");
  }

  async function publicar() {
    if (!dados || alterado || trava.current) return;
    await operar(async () => {
      const nova = await whiteLabel.publicar(empresaId, dados.revisao);
      setDados(nova);
      setPrevia(undefined);
      setFeedback("Tema publicado.");
    }, "tema");
    setConfirmacao(false);
  }

  return <Dialog open={confirmacao} onOpenChange={alterarConfirmacao}>
    <div className="space-y-6">
    <header>
      <BackLink href={`/admin/empresas/${empresaId}`} label="Voltar para empresa" />
      <div className="mt-3">
        <PageTitle>{dados?.nomeEmpresa ? `Identidade visual de ${dados.nomeEmpresa}` : "Identidade visual"}</PageTitle>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Configure a marca que a empresa usa nas superfícies autorizadas.</p>
      </div>
    </header>
    {carregando && <LoadingState message="Carregando identidade visual…" />}
    {!carregando && !dados && <ErrorState title="Identidade visual indisponível" description={erro ?? "Tente novamente."} onRetry={recarregar} />}
    {!carregando && dados && tema && <>
      {dados.publicada && <Card className="space-y-3 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Tema publicado</h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Nome de exibição</dt><dd>{dados.publicada.tema.nome}</dd></div>
          <div><dt className="text-muted">Revisão</dt><dd>{dados.publicada.versao}</dd></div>
          <div><dt className="text-muted">Cor primária</dt><dd>{dados.publicada.tema.primaria}</dd></div>
          <div><dt className="text-muted">Cor secundária</dt><dd>{dados.publicada.tema.secundaria}</dd></div>
          <div><dt className="text-muted">Cabeçalho e navegação</dt><dd>{dados.publicada.tema.cabecalho === "PADRAO" ? "Padrão" : "Cor secundária"}</dd></div>
          <div><dt className="text-muted">Cantos</dt><dd>{dados.publicada.tema.cantos === "PADRAO" ? "Padrão" : "Retos"}</dd></div>
          <div><dt className="text-muted">Logo</dt><dd>{dados.publicada.temLogo ? "Configurado" : "Padrão"}</dd></div>
          <div><dt className="text-muted">Favicon</dt><dd>{dados.publicada.temFavicon ? "Configurado" : "Padrão"}</dd></div>
        </dl>
      </Card>}
      <Card className="space-y-5 p-5 sm:p-6">
        <div>
          <h2 ref={tituloRascunho} tabIndex={-1} className="text-xl font-semibold">Rascunho</h2>
          <p className="mt-1 text-sm text-muted">
            {dados.publicada ? `Publicação vigente: revisão ${dados.publicada.versao}` : "Esta empresa ainda não tem tema publicado."}
          </p>
        </div>
        {!dados.habilitado && <p className="text-sm text-muted" role="status">White-label desabilitado. A configuração está disponível para consulta.</p>}
        {erro && <p id="wl-erro" className="text-sm text-danger" role="alert">{erro}</p>}
        {feedback && <p className="text-sm text-success" role="status">{feedback}</p>}
        {ocupado && <p className="text-sm text-muted" role="status">Processando a alteração…</p>}
        {conflito && <Button type="button" variant="secondary" onClick={recarregar}>Recarregar versão do servidor</Button>}
        <form onSubmit={salvar} aria-busy={ocupado}>
          <fieldset disabled={!dados.habilitado || ocupado || conflito} className="space-y-5"
            aria-describedby={campoComErro === "tema" ? "wl-erro" : undefined}>
            <div className="space-y-2">
              <Label htmlFor="wl-nome">Nome de exibição</Label>
              <Input ref={nomeInput} id="wl-nome" value={tema.nome} maxLength={LIMITE_NOME_EXIBICAO} required
                aria-invalid={campoComErro === "nome"}
                aria-describedby={campoComErro === "nome" ? "wl-erro" : undefined}
                onChange={(e) => mudar("nome", e.currentTarget.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="wl-primaria">Cor primária</Label>
                <Input id="wl-primaria" type="color" value={tema.primaria} onChange={(e) => mudar("primaria", e.currentTarget.value)} />
              </div>
              <div className="space-y-2"><Label htmlFor="wl-secundaria">Cor secundária</Label>
                <Input id="wl-secundaria" type="color" value={tema.secundaria} onChange={(e) => mudar("secundaria", e.currentTarget.value)} />
              </div>
              <div className="space-y-2"><Label htmlFor="wl-cabecalho">Fundo do cabeçalho e navegação</Label>
                <select id="wl-cabecalho" className={selectClass}
                  value={tema.cabecalho} onChange={(e) => mudar("cabecalho", e.currentTarget.value === "SECUNDARIA" ? "SECUNDARIA" : "PADRAO")}>
                  <option value="PADRAO">Padrão</option><option value="SECUNDARIA">Cor secundária</option>
                </select>
              </div>
              <div className="space-y-2"><Label htmlFor="wl-cantos">Cantos de botões, cards e campos</Label>
                <select id="wl-cantos" className={selectClass}
                  value={tema.cantos} onChange={(e) => mudar("cantos", e.currentTarget.value === "RETOS" ? "RETOS" : "PADRAO")}>
                  <option value="PADRAO">Padrão</option><option value="RETOS">Retos</option>
                </select>
              </div>
              <div className="space-y-2"><Label htmlFor="wl-logo">Logo</Label>
                <Input ref={logoInput} id="wl-logo" type="file" accept="image/png,image/webp" aria-invalid={campoComErro === "logo"}
                  aria-describedby={campoComErro === "logo" ? "wl-logo-ajuda wl-erro" : "wl-logo-ajuda"}
                  onChange={(e) => setLogo(e.currentTarget.files?.[0])} />
                <p id="wl-logo-ajuda" className="text-sm text-muted">{dados.temLogo ? "Logo configurado. " : ""}PNG ou WebP, até 2 MiB e 2.048 pixels por lado.</p>
                <Button variant="secondary" disabled={!logo || !dados.habilitado || ocupado || conflito} onClick={() => enviar("logo", logo)}>Enviar logo</Button>
              </div>
              <div className="space-y-2"><Label htmlFor="wl-favicon">Favicon</Label>
                <Input ref={faviconInput} id="wl-favicon" type="file" accept="image/png" aria-invalid={campoComErro === "favicon"}
                  aria-describedby={campoComErro === "favicon" ? "wl-favicon-ajuda wl-erro" : "wl-favicon-ajuda"}
                  onChange={(e) => setFavicon(e.currentTarget.files?.[0])} />
                <p id="wl-favicon-ajuda" className="text-sm text-muted">{dados.temFavicon ? "Favicon configurado. " : ""}PNG quadrado, de 32 a 512 pixels por lado, até 256 KiB.</p>
                <Button variant="secondary" disabled={!favicon || !dados.habilitado || ocupado || conflito} onClick={() => enviar("favicon", favicon)}>Enviar favicon</Button>
              </div>
            </div>
            {alterado && <p className="text-sm text-muted">Salve as alterações do rascunho para abrir a prévia ou publicar.</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="secondary" disabled={!dados.habilitado || ocupado || conflito || !alterado}>Salvar rascunho</Button>
              <Button type="button" variant="secondary" disabled={!dados.habilitado || ocupado || conflito || alterado}
                onClick={() => void operar(async () => setPrevia(await whiteLabel.previa(empresaId)))}>Abrir prévia</Button>
              <DialogTrigger asChild>
                <Button ref={publicarTrigger} type="button" disabled={!dados.habilitado || ocupado || conflito || alterado}>Publicar tema</Button>
              </DialogTrigger>
            </div>
          </fieldset>
        </form>
      </Card>
      {previa && <Previa id={empresaId} dados={previa} />}
    </>}
    </div>
      <DialogContent closeDisabled={ocupado} onCloseAutoFocus={(evento) => {
        const botao = publicarTrigger.current;
        const destino = botao && !botao.matches(":disabled") ? botao : tituloRascunho.current;
        if (destino) {
          evento.preventDefault();
          destino.focus();
        }
      }}>
        <DialogHeader><DialogTitle>Publicar identidade visual?</DialogTitle>
          <DialogDescription>A revisão atual do rascunho substituirá o tema vigente de {dados?.nomeEmpresa ?? "esta empresa"}.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" disabled={ocupado} onClick={() => setConfirmacao(false)}>Cancelar</Button>
          <Button loading={ocupado} onClick={publicar}>{ocupado ? "Publicando…" : "Confirmar publicação"}</Button>
        </DialogFooter>
      </DialogContent>
  </Dialog>;
}
