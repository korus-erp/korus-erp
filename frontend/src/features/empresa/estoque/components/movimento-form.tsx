"use client";
import { gerarUuid } from "@/lib/uuid";

import { useFeedbackState } from "@/components/ui/use-feedback-state";
import { useToast } from "@/components/ui/toast";

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  MapPin,
  Package,
} from "lucide-react";
import { LoadingState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { formatarMoedaBRL } from "@/lib/moeda";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  Local,
  ProdutoLocal,
} from "@/features/empresa/locais/model/local";
import type {
  UnidadeFisica,
  UnidadesPage,
} from "@/features/empresa/produtos/model/unidade-fisica";
import { listarUnidades } from "@/features/empresa/produtos/services/catalogo-actions-service";
import {
  classificacoes,
  comandoDoFormulario,
  unidadeElegivel,
  type Classificacao,
  type ComandoMovimento,
  type Diagnostico,
  type TipoMovimento,
} from "../model/estoque";
import styles from "./stock-workspace.module.css";
import { AvailabilitySummary } from "./availability-summary";
import type { Pagina, Saldo } from "../model/estoque";
import { estoqueRequest } from "../services/estoque-http";

export const selectClass =
  "min-h-10 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-interactive disabled:cursor-not-allowed";

export function MovimentoForm({
  empresaId,
  filialId,
  produtos,
  locais,
  onSaved,
  lookup,
}: {
  empresaId: string;
  filialId: string;
  produtos: ProdutoLocal[];
  locais: Local[];
  onSaved: () => void;
  lookup?: ReactNode;
}) {
  const [disponivel, setDisponivel] = useState<number | null>(null);
  const [saldoLoading, setSaldoLoading] = useState(false);
  const [saldoErro, setSaldoErro] = useState("");
  const [produto, setProduto] = useState<ProdutoLocal | null>(null);
  const [local, setLocal] = useState<Local | null>(null);
  const [tipo, setTipo] = useState<TipoMovimento>("ENTRADA");
  const [sentido, setSentido] = useState<"AUMENTO" | "REDUCAO">("AUMENTO");
  const [classificacao, setClassificacao] =
    useState<Classificacao>("PROPRIO_LOJA");
  const [quantidade, setQuantidade] = useState("1");
  const [origem, setOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [custo, setCusto] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [observacao, setObservacao] = useState("");
  const [selecionadas, setSelecionadas] = useState<
    Record<string, UnidadeFisica>
  >({});
  const [unidades, setUnidades] = useState<UnidadesPage | null>(null);
  const [pagina, setPagina] = useState(1);
  const [diagnostico, setDiagnostico] = useState<Diagnostico | null>(null);
  const [loading, setLoading] = useState(false);
  const [versao, setVersao] = useState(0);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useFeedbackState<string>("", "error");
  const notify = useToast();
  const [confirmacao, setConfirmacao] = useState<ComandoMovimento | null>(null);
  const guard = useRef(false);
  const tentativas = useRef(new Map<string, string>());
  const individual = produto?.controleEstoque === "UNIDADES";
  const reducao =
    tipo === "SAIDA" || (tipo === "AJUSTE" && sentido === "REDUCAO");
  const ids = Object.keys(selecionadas).sort();
  const selecaoValida =
    ids.length > 0 &&
    Object.values(selecionadas).every((u) =>
      unidadeElegivel(u, reducao, classificacao, local?.id ?? ""),
    );

  useEffect(() => {
    if (!produto || produto.controleEstoque !== "UNIDADES") return;
    let atual = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setDiagnostico(null);
      Promise.all([
        listarUnidades(
          empresaId,
          filialId,
          produto.id,
          pagina,
          controller.signal,
        ),
        estoqueRequest<Diagnostico>(filialId, `reconciliacao/${produto.id}`),
      ])
        .then(([lista, base]) => {
          if (atual) {
            setUnidades(lista);
            setDiagnostico(base);
          }
        })
        .catch(() => {
          if (atual) {
            setUnidades(null);
            setErro(
              "Não foi possível consultar unidades e conferência. Atualize a seleção.",
            );
          }
        })
        .finally(() => {
          if (atual) setLoading(false);
        });
    }, 0);
    return () => {
      atual = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [empresaId, filialId, produto, pagina, versao, setErro]);

  useEffect(() => {
    let atual = true;
    const timer = setTimeout(() => {
      setSaldoErro("");
      setDisponivel(null);
      if (!produto || (classificacao === "PROPRIO_LOJA" && !local)) {
        setSaldoLoading(false);
        return;
      }
      setSaldoLoading(true);
      estoqueRequest<Pagina<Saldo>>(filialId, "saldos", {
        produtoId: produto.id,
        classificacao,
        ...(classificacao === "PROPRIO_LOJA" ? { localId: local!.id } : {}),
      })
        .then((page) => {
          if (atual)
            setDisponivel(
              page.itens.find(
                (s) =>
                  s.produtoId === produto.id &&
                  s.classificacao === classificacao,
              )?.disponivel ?? 0,
            );
        })
        .catch(() => {
          if (atual)
            setSaldoErro("Não foi possível consultar a disponibilidade.");
        })
        .finally(() => {
          if (atual) setSaldoLoading(false);
        });
    }, 0);
    return () => {
      atual = false;
      clearTimeout(timer);
    };
  }, [filialId, produto, local, classificacao, versao]);
  function revisar(event: FormEvent) {
    event.preventDefault();
    setErro("");
    if (
      !produto ||
      (classificacao === "PROPRIO_LOJA" && !local) ||
      (individual && (loading || !diagnostico?.coerente || !selecaoValida))
    ) {
      setErro(
        "Selecione produto, local e unidades disponíveis; produtos por unidades exigem conferência coerente.",
      );
      return;
    }
    try {
      setConfirmacao(comandoDoFormulario({
        tipo,
        produtoId: produto.id,
        classificacao,
        quantidade,
        localId: local?.id ?? "",
        ...(individual ? { unidadesIds: ids } : {}),
        sentido,
        origem,
        destino,
        custo,
        justificativa,
        observacao,
      }));
    } catch {
      setErro("Confira o custo unitário antes de continuar.");
    }
  }
  async function confirmar() {
    if (!confirmacao || guard.current) return;
    guard.current = true;
    setBusy(true);
    setErro("");
    const conteudo = JSON.stringify({ filialId, ...confirmacao });
    let chave = tentativas.current.get(conteudo);
    if (!chave) {
      chave = gerarUuid();
      tentativas.current.set(conteudo, chave);
    }
    try {
      await estoqueRequest(
        filialId,
        "movimentos",
        {},
        { ...confirmacao, chaveIdempotencia: chave },
      );
      tentativas.current.delete(conteudo);
      setConfirmacao(null);
      setProduto(null);
      setLocal(null);
      setTipo("ENTRADA");
      setSentido("AUMENTO");
      setClassificacao("PROPRIO_LOJA");
      setQuantidade("1");
      setOrigem("");
      setDestino("");
      setCusto("");
      setJustificativa("");
      setObservacao("");
      setSelecionadas({});
      setUnidades(null);
      setPagina(1);
      setLoading(false);
      setDisponivel(null);
      setSaldoLoading(false);
      setSaldoErro("");
      notify({ type: "success", title: "Operação concluída", message: "Movimentação confirmada. Saldos e histórico atualizados." });
      setDiagnostico(null);
      onSaved();
    } catch (error) {
      setErro(
        error instanceof Error
          ? error.message
          : "Não foi possível confirmar a operação.",
      );
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  return (
    <div className={styles.movementLayout}>
      <section className={styles.movementCard}>
        <div className={styles.cardHead}>
          <div>
            <h2 className="text-lg font-semibold">Registrar movimentação</h2>
            <p>Informe a operação e o produto para continuar.</p>
          </div>
          <span className="rounded-full bg-subtle px-2 py-1 text-xs text-muted">
            Estoque
          </span>
        </div>
        {erro && <p role="alert">{erro}</p>}

        <form aria-label="Registrar movimentação" onSubmit={revisar}>
          <fieldset
            disabled={busy || Boolean(confirmacao)}
            className={styles.formGrid}
          >
            <label className={styles.full}>
              Produto da movimentação
              <select
                className={selectClass}
                required
                value={produto?.id ?? ""}
                onChange={(e) => {
                  setLoading(false);
                  setDisponivel(null);
                  setProduto(
                    produtos.find((p) => p.id === e.target.value) ?? null,
                  );
                  setSelecionadas({});
                  setPagina(1);
                  setDiagnostico(null);
                  setUnidades(null);
                }}
              >
                <option value="">Selecione explicitamente</option>
                {produto && !produtos.some((p) => p.id === produto.id) && (
                  <option value={produto.id}>{produto.nome}</option>
                )}
                {produtos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tipo de movimentação
              <select
                className={selectClass}
                value={tipo}
                onChange={(e) => {
                  setTipo(e.target.value as TipoMovimento);
                  setOrigem("");
                  setDestino("");
                  setCusto("");
                  setJustificativa("");
                  setSelecionadas({});
                }}
              >
                <option value="ENTRADA">Entrada manual</option>
                <option value="SAIDA">Saída</option>
                <option value="AJUSTE">Ajuste</option>
              </select>
            </label>
            <label>
              Classificação da movimentação
              <select
                className={selectClass}
                value={classificacao}
                onChange={(e) => {
                  setClassificacao(e.target.value as Classificacao);
                  setDisponivel(null);
                  setLocal(null);
                  setSelecionadas({});
                }}
              >
                {Object.entries(classificacoes).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {classificacao === "PROPRIO_LOJA" && (
              <label className={styles.full}>
                {tipo === "ENTRADA"
                  ? "Local de destino físico"
                  : tipo === "SAIDA"
                    ? "Local de origem físico"
                    : "Local afetado"}
                <select
                  className={selectClass}
                  required
                  value={local?.id ?? ""}
                  onChange={(e) => {
                    setDisponivel(null);
                    setLocal(
                      locais.find((l) => l.id === e.target.value && l.ativo) ??
                        null,
                    );
                    setSelecionadas({});
                  }}
                >
                  <option value="">Selecione explicitamente</option>
                  {local && !locais.some((l) => l.id === local.id) && (
                    <option value={local.id}>
                      {local.codigo} · {local.descricao}
                    </option>
                  )}
                  {locais
                    .filter((l) => l.ativo)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.codigo} · {l.descricao}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {classificacao === "PROPRIO_TERCEIRO" && (
              <p>
                Estoque em terceiros não utiliza local interno. Esta operação
                não realiza envio ou recebimento de terceiros.
              </p>
            )}
            {tipo === "AJUSTE" && (
              <label className={styles.full}>
                Sentido do ajuste
                <select
                  className={selectClass}
                  value={sentido}
                  onChange={(e) => {
                    setSentido(e.target.value as typeof sentido);
                    setCusto("");
                    setSelecionadas({});
                  }}
                >
                  <option value="AUMENTO">Aumento</option>
                  <option value="REDUCAO">Redução</option>
                </select>
              </label>
            )}
            {!individual && (
              <label>
                Quantidade
                <Input
                  type="number"
                  min={1}
                  max={2147483647}
                  step={1}
                  required
                  value={quantidade}
                  onChange={(e) => setQuantidade(e.target.value)}
                />
              </label>
            )}
            {!reducao && (
              <label>
                Custo unitário (opcional)
                <MoneyInput
                  value={custo}
                  onChange={setCusto}
                />
              </label>
            )}
            {tipo !== "SAIDA" && (
              <label className={tipo === "ENTRADA" ? styles.full : undefined}>
                Origem da operação
                <Input
                  required={tipo === "ENTRADA"}
                  maxLength={200}
                  value={origem}
                  onChange={(e) => setOrigem(e.target.value)}
                />
              </label>
            )}
            {tipo !== "ENTRADA" && (
              <label className={tipo === "SAIDA" ? styles.full : undefined}>
                Destino da operação
                <Input
                  required={tipo === "SAIDA"}
                  maxLength={200}
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                />
              </label>
            )}
            {tipo === "AJUSTE" && (
              <label className={styles.full}>
                Justificativa do ajuste
                <Textarea
                  placeholder="Informe o motivo"
                  required
                  maxLength={500}
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                />
              </label>
            )}
            <label className={styles.full}>
              Observação (opcional)
              <Textarea
                placeholder="Informações adicionais sobre a movimentação"
                maxLength={1000}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
              />
            </label>
            {individual && (
              <div className="space-y-3 sm:col-span-2">
                <h3 className="font-semibold">
                  Selecionar unidades específicas
                </h3>
                {loading && (
                  <LoadingState
                    spinnerOnly
                    message="Consultando unidades e conferência…"
                  />
                )}
                {!loading && !diagnostico?.coerente && (
                  <p role="alert">
                    Movimentação indisponível: a conferência está divergente ou
                    não pôde ser validada. Solicite a reconciliação ao
                    administrador.
                  </p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loading}
                  onClick={() => setVersao((v) => v + 1)}
                >
                  Atualizar unidades e conferência
                </Button>
                {unidades?.itens.map((u) => (
                  <label key={u.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(selecionadas[u.id])}
                      disabled={
                        loading ||
                        !diagnostico?.coerente ||
                        !unidadeElegivel(
                          u,
                          reducao,
                          classificacao,
                          local?.id ?? "",
                        )
                      }
                      onChange={(e) =>
                        setSelecionadas((antes) => {
                          const next = { ...antes };
                          if (e.target.checked) next[u.id] = u;
                          else delete next[u.id];
                          return next;
                        })
                      }
                    />
                    {u.id}
                    {u.imeis.length
                      ? ` · IMEI ${u.imeis.join(", ")}`
                      : " · Sem IMEI"}
                  </label>
                ))}
                {!loading && unidades?.total === 0 && (
                  <p>Nenhuma unidade cadastrada para este produto.</p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={loading || pagina <= 1}
                    onClick={() => setPagina((p) => p - 1)}
                  >
                    Unidades anteriores
                  </Button>
                  <span>
                    Página {pagina} · {ids.length} unidades selecionadas
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      loading || !unidades || pagina * 20 >= unidades.total
                    }
                    onClick={() => setPagina((p) => p + 1)}
                  >
                    Próximas unidades
                  </Button>
                </div>
                {ids.length > 0 && (
                  <ul>
                    {ids.map((id) => (
                      <li key={id}>
                        {id}{" "}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setSelecionadas((antes) => {
                              const next = { ...antes };
                              delete next[id];
                              return next;
                            })
                          }
                        >
                          Remover unidade {id}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </fieldset>{" "}
          <div className={styles.formFooter}>
            <Button
              type="submit"
              disabled={
                busy ||
                Boolean(confirmacao) ||
                loading ||
                (individual && (!diagnostico?.coerente || !selecaoValida))
              }
            >
              Revisar movimentação <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </div>
        </form>
        {lookup}
        <Dialog
          open={Boolean(confirmacao)}
          onOpenChange={(open) => {
            if (!open && !busy) setConfirmacao(null);
          }}
        >
          <DialogContent className={styles.dialog} aria-busy={busy}>
            <DialogHeader>
              <DialogTitle>Confirmar movimentação de estoque</DialogTitle>
              <DialogDescription>
                Confira o produto, a quantidade e o local antes de registrar.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-5">
              <section
                aria-label="Resumo da movimentação"
                className="border-b border-line"
              >
                <div className="flex items-start justify-between gap-4 pb-4">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-medium text-muted">
                      {reducao ? (
                        <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                      ) : (
                        <ArrowDownLeft aria-hidden="true" className="h-4 w-4" />
                      )}
                      {confirmacao?.tipo === "ENTRADA"
                        ? "Entrada manual"
                        : confirmacao?.tipo === "SAIDA"
                          ? "Saída de estoque"
                          : reducao
                            ? "Ajuste de redução"
                            : "Ajuste de aumento"}
                    </p>
                    <h3 className="mt-2 break-words text-xl font-semibold">
                      {produto?.nome}
                    </h3>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-3xl font-semibold tabular-nums">
                      {confirmacao?.quantidade.toLocaleString("pt-BR")}
                    </p>
                    <p className="text-sm text-muted">
                      {confirmacao?.quantidade === 1 ? "unidade" : "unidades"}
                    </p>
                  </div>
                </div>
                <p className="rounded-control bg-subtle p-3 text-sm text-muted">
                  {reducao ? "Esta operação reduz" : "Esta operação aumenta"} o
                  saldo disponível em{" "}
                  {confirmacao?.quantidade.toLocaleString("pt-BR")}{" "}
                  {confirmacao?.quantidade === 1 ? "unidade" : "unidades"}.
                </p>
              </section>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div className="border-b border-line py-3">
                  <dt className="flex items-center gap-2 text-sm text-muted">
                    <Package aria-hidden="true" className="h-4 w-4" />
                    Classificação
                  </dt>
                  <dd className="mt-2 font-medium">
                    {confirmacao && classificacoes[confirmacao.classificacao]}
                  </dd>
                </div>
                <div className="rounded-control border border-line p-4">
                  <dt className="flex items-center gap-2 text-sm text-muted">
                    <MapPin aria-hidden="true" className="h-4 w-4" />
                    Local físico
                  </dt>
                  <dd className="mt-2 break-words font-medium">
                    {confirmacao?.localId
                      ? `${local?.codigo} · ${local?.descricao}`
                      : "Sem local interno"}
                  </dd>
                </div>
              </dl>
              {(confirmacao?.origem ||
                confirmacao?.destino ||
                confirmacao?.custoUnitario ||
                confirmacao?.justificativa ||
                confirmacao?.observacao) && (
                <section
                  aria-labelledby="revisao-dados-title"
                  className="space-y-3"
                >
                  <h3
                    id="revisao-dados-title"
                    className="text-sm font-semibold"
                  >
                    Dados da operação
                  </h3>
                  <dl className="divide-y divide-line rounded-control border border-line px-4">
                    {[
                      ["Origem da operação", confirmacao?.origem],
                      ["Destino da operação", confirmacao?.destino],
                      [
                        "Custo unitário",
                        confirmacao?.custoUnitario
                          ? formatarMoedaBRL(confirmacao.custoUnitario)
                          : undefined,
                      ],
                      ["Justificativa", confirmacao?.justificativa],
                      ["Observação", confirmacao?.observacao],
                    ]
                      .filter(([, valor]) => valor)
                      .map(([rotulo, valor]) => (
                        <div
                          key={rotulo}
                          className="grid gap-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
                        >
                          <dt className="text-sm text-muted">{rotulo}</dt>
                          <dd className="whitespace-pre-wrap break-words text-sm font-medium">
                            {valor}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </section>
              )}
              {confirmacao?.unidadesIds && (
                <details className="rounded-control border border-line p-4">
                  <summary className="cursor-pointer rounded-control text-sm font-medium focus-visible:outline-2 focus-visible:outline-interactive">
                    Unidades selecionadas ({confirmacao.unidadesIds.length})
                  </summary>
                  <ul className="mt-3 max-h-40 space-y-2 overflow-y-auto text-sm">
                    {confirmacao.unidadesIds.map((id) => (
                      <li
                        key={id}
                        className="break-all rounded-control bg-subtle px-3 py-2"
                      >
                        {selecionadas[id]?.imeis.length
                          ? `IMEI: ${selecionadas[id].imeis.join(" / ")}`
                          : "Sem IMEI"}
                        <span className="mt-1 block font-mono text-xs text-muted">
                          {id}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="text-sm leading-6 text-muted">
                Ao confirmar, a movimentação será registrada no histórico e na
                auditoria da filial.
              </p>
              {erro && (
                <p
                  role="alert"
                  className="rounded-control border border-danger bg-surface p-3 text-sm text-danger"
                >
                  {erro}
                </p>
              )}
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirmacao(null)}
              >
                Voltar ao formulário
              </Button>
              <Button loading={busy} onClick={() => void confirmar()}>
                Confirmar movimentação
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>{" "}
      <AvailabilitySummary
        productName={produto?.nome}
        location={local?.descricao}
        control={individual ? "Por unidades" : "Por quantidade"}
        classification={classificacoes[classificacao]}
        loading={saldoLoading}
        error={saldoErro}
        before={
          produto && (classificacao === "PROPRIO_TERCEIRO" || local)
            ? disponivel
            : null
        }
        after={
          disponivel === null
            ? null
            : disponivel +
              (reducao ? -1 : 1) *
                (individual ? ids.length : Number(quantidade))
        }
        onRetry={() => setVersao((v) => v + 1)}
      />
    </div>
  );
}
