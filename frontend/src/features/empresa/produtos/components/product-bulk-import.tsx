"use client";

import { useToast } from "@/components/ui/toast";

import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  camposCsv,
  modeloCsv,
  type CampoCsv,
  type ComandoImportacao,
  type ResultadoImportacao,
} from "../model/importacao";
import { baixarCsv, importarCsv } from "../services/importacao-service";
import { catalogoMutationMessage } from "../services/catalogo-actions-service";
import { CatalogoRequestError } from "../services/catalogo-service";

export function ProductBulkImport({
  empresaId,
  filialId,
  onClose,
  onImported,
}: {
  empresaId: string;
  filialId: string;
  onClose: () => void;
  onImported: (message: string) => void;
}) {
  const notify = useToast();
  const router = useRouter();
  const [modo, setModo] = useState<ComandoImportacao["modo"]>("DEFINIDO");
  const [csv, setCsv] = useState("");
  const [nome, setNome] = useState("");
  const [mapa, setMapa] = useState<NonNullable<ComandoImportacao["mapa"]>>({});
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [cabecalhos, setCabecalhos] = useState<string[]>([]);
  const [error, setError] = useFeedbackState<string | null>(null, "error");
  const [busy, setBusy] = useState(false);
  const guard = useRef(false);
  const fileVersion = useRef(0);
  const previa = resultado?.estado === "PREVIA" ? resultado : null;

  function reportPreview(result: ResultadoImportacao) {
    if (result.estado === "PREVIA") notify({ type: "info", title: "Prévia disponível", message: "Confira o resultado antes de confirmar a importação." });
    if (result.estado === "MAPEAR") notify({ type: "info", title: "Mapeie as colunas", message: "Associe as colunas do arquivo antes de continuar." });
    if (result.estado === "REJEITADA") notify({ type: "warning", title: "Arquivo recusado", message: "Confira os problemas apresentados na prévia." });
  }

  function falha(error: unknown) {
    if (
      error instanceof CatalogoRequestError &&
      error.kind === "unauthenticated"
    )
      { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar." }); router.replace("/login"); }
    else setError(catalogoMutationMessage(error));
  }
  function trocarModo(next: ComandoImportacao["modo"]) {
    if (guard.current) return;
    fileVersion.current++;
    setModo(next);
    setCsv("");
    setNome("");
    setMapa({});
    setResultado(null);
    setCabecalhos([]);
    setError(null);
  }
  async function selecionar(file?: File) {
    const version = ++fileVersion.current;
    setResultado(null);
    setCabecalhos([]);
    setError(null);
    setCsv("");
    setNome(file?.name ?? "");
    setMapa({});
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv") || file.size > 1_000_000) {
      setError("Envie um arquivo .csv de até 1 MB.");
      return;
    }
    guard.current = true;
    setBusy(true);
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      if (version !== fileVersion.current) return;
      setCsv(text);
      if (modo === "LIVRE") {
        const res = await importarCsv(
          empresaId,
          filialId,
          { csv: text, modo },
          false,
        );
        if (version !== fileVersion.current) return;
        setResultado(res);
        reportPreview(res);
        setCabecalhos(res.cabecalhos);
      }
    } catch (error) {
      if (error instanceof TypeError)
        setError(
          "Não foi possível ler o arquivo. Salve o CSV em UTF-8 e tente novamente.",
        );
      else falha(error);
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  async function processar(confirmar: boolean) {
    if (guard.current || !csv || (confirmar && !previa)) return;
    guard.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await importarCsv(
        empresaId,
        filialId,
        {
          csv,
          modo,
          ...(modo === "LIVRE" ? { mapa } : {}),
          ...(confirmar && previa ? { revisao: previa.revisao } : {}),
        },
        confirmar,
      );
      setResultado(res);
      reportPreview(res);
      setCabecalhos(res.cabecalhos);
      if (res.estado === "IMPORTADA")
        onImported(
          `${res.criados} produto(s) criado(s) e ${res.atualizados} atualizado(s).`,
        );
      if (res.estado === "JA_IMPORTADA")
        onImported(
          "Este arquivo já foi importado nesta filial. Nenhum cadastro foi duplicado.",
        );
    } catch (error) {
      falha(error);
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !guard.current) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-4xl"
        onCloseAutoFocus={(event) => {
          const fallback = document.getElementById("bulk-import-button");
          if (fallback) {
            event.preventDefault();
            fallback.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Cadastrar em lote</DialogTitle>
          <DialogDescription>
            Importe ou atualize produtos na filial selecionada. Nenhuma unidade
            física ou entrada de estoque será criada.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5" aria-busy={busy}>
          <div
            role="tablist"
            aria-label="Formato do CSV"
            className="flex gap-2 border-b border-line pb-3"
          >
            {(["DEFINIDO", "LIVRE"] as const).map((tab) => (
              <Button
                key={tab}
                id={`bulk-tab-${tab}`}
                role="tab"
                aria-selected={modo === tab}
                aria-controls={`bulk-panel-${tab}`}
                tabIndex={modo === tab ? 0 : -1}
                disabled={busy}
                variant={modo === tab ? "primary" : "ghost"}
                onClick={() => trocarModo(tab)}
                onKeyDown={(e) => {
                  if (
                    !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                  )
                    return;
                  e.preventDefault();
                  const next =
                    e.key === "Home"
                      ? "DEFINIDO"
                      : e.key === "End"
                        ? "LIVRE"
                        : tab === "DEFINIDO"
                          ? "LIVRE"
                          : "DEFINIDO";
                  trocarModo(next);
                  document.getElementById(`bulk-tab-${next}`)?.focus();
                }}
              >
                {tab === "DEFINIDO" ? "Modelo definido" : "Modelo livre"}
              </Button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`bulk-panel-${modo}`}
            aria-labelledby={`bulk-tab-${modo}`}
            className="space-y-4"
          >
            {modo === "DEFINIDO" ? (
              <div className="space-y-2">
                <p className="text-sm text-muted">
                  Baixe o modelo e preencha os campos sem alterar os cabeçalhos.
                  Para atualizar, exporte o catálogo e mantenha os IDs.
                </p>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => baixarCsv(modeloCsv, "modelo-produtos.csv")}
                >
                  Baixar modelo CSV
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted">
                Envie seu CSV e associe cada campo do cadastro a uma coluna do
                arquivo. Colunas não associadas serão ignoradas.
              </p>
            )}
            <p className="text-sm text-muted">
              UTF-8, vírgula ou ponto e vírgula, até 500 linhas e 1 MB. Preços
              sem separador de milhar. Novos produtos exigem nome, categoria,
              preço de venda e controle de estoque (QUANTIDADE ou UNIDADES).
              Condição: NOVO ou SEMINOVO.
            </p>
            <p className="text-sm text-muted">
              ID vazio cria um produto; ID preenchido atualiza somente esse
              produto nesta filial. Células vazias preservam informações
              existentes. Categorias ausentes serão criadas somente por
              administradores. Qualquer erro rejeita o arquivo inteiro.
            </p>
            <div className="space-y-2">
              <Label htmlFor="bulk-file">Arquivo CSV</Label>
              <Input
                key={modo}
                id="bulk-file"
                type="file"
                accept=".csv,text/csv"
                disabled={busy}
                aria-describedby={error ? "bulk-error" : undefined}
                aria-invalid={!!error}
                onChange={(e) => {
                  void selecionar(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {nome && (
                <p className="text-xs text-muted">
                  Arquivo selecionado: {nome}
                </p>
              )}
            </div>
            {modo === "LIVRE" && cabecalhos.length > 0 && (
              <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
                <legend className="mb-3 text-sm font-semibold">
                  Equivalência entre colunas e cadastro
                </legend>
                {(Object.keys(camposCsv) as CampoCsv[]).map((campo) => (
                  <div key={campo} className="space-y-1">
                    <Label htmlFor={`bulk-map-${campo}`}>
                      {camposCsv[campo]}
                    </Label>
                    <select
                      id={`bulk-map-${campo}`}
                      className="select-control h-10 w-full"
                      value={mapa[campo] ?? ""}
                      onChange={(e) => {
                        const next = { ...mapa };
                        if (e.target.value) next[campo] = e.target.value;
                        else delete next[campo];
                        setMapa(next);
                        setResultado(null);
                        setError(null);
                      }}
                    >
                      <option value="">Não associar</option>
                      {cabecalhos.map((header) => (
                        <option
                          key={header}
                          value={header}
                          disabled={Object.entries(mapa).some(
                            ([key, value]) => key !== campo && value === header,
                          )}
                        >
                          {header}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </fieldset>
            )}
          </div>
          {error && (
            <p id="bulk-error" role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          {resultado?.estado === "REJEITADA" && (
            <section role="alert" className="space-y-2 text-sm text-danger">
              <h3 className="font-semibold">
                Arquivo rejeitado. Nenhuma alteração foi gravada.
              </h3>
              <ul className="list-disc pl-5">
                {resultado.erros.map((e, i) => (
                  <li key={i}>
                    {e.linha ? `Linha ${e.linha}: ` : ""}
                    {e.motivo}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted">
              Processando arquivo…
            </p>
          )}
          {previa && (
            <section className="space-y-3" aria-label="Prévia da importação">
              <p role="status" className="text-sm font-semibold">
                Revise {previa.linhas.length} produto(s) antes de confirmar.
              </p>
              {previa.novasCategorias.length > 0 && (
                <p className="text-sm text-muted">
                  Categorias a criar: {previa.novasCategorias.join(", ")}.
                </p>
              )}
              <Table>
                <TableCaption className="sr-only">
                  Produtos a criar ou atualizar
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Linha</TableHead>
                    <TableHead>Ação</TableHead>
                    <TableHead mobileRole="title">Produto</TableHead>
                    <TableHead mobileFullWidth>Dados informados</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previa.linhas.map((linha) => (
                    <TableRow key={linha.linha}>
                      <TableCell>{linha.linha}</TableCell>
                      <TableCell>
                        {linha.acao === "CRIAR" ? "Criar" : "Atualizar"}
                      </TableCell>
                      <TableCell className="break-words">
                        {linha.nome}
                      </TableCell>
                      <TableCell>
                        <dl className="space-y-1">
                          {Object.entries(linha.valores).map(
                            ([campo, valor]) => (
                              <div key={campo} className="break-words">
                                <dt className="inline font-semibold">
                                  {camposCsv[campo as CampoCsv]}:{" "}
                                </dt>
                                <dd className="inline">{valor}</dd>
                              </div>
                            ),
                          )}
                        </dl>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-sm text-muted">
                Ao confirmar, os cadastros indicados serão criados ou
                atualizados na filial selecionada. O arquivo será gravado
                integralmente.
              </p>
            </section>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="secondary"
            disabled={
              busy || !csv || (modo === "LIVRE" && !Object.keys(mapa).length)
            }
            onClick={() => void processar(false)}
          >
            Gerar prévia
          </Button>
          {previa && (
            <Button disabled={busy} onClick={() => void processar(true)}>
              Confirmar importação
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
