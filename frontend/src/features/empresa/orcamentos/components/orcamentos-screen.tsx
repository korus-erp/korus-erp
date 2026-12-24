"use client";

import {
  Dialog, DialogBody, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { FiltrosOrcamentos } from "./filtros-orcamentos";
import { DocumentoEmitido } from "./documento-emitido";

import { useEffect, useRef, useState, useMemo } from "react";
import { Plus } from "lucide-react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Paginacao } from "./paginacao";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-title";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import {
  estadosOrcamento,
  reais,
  identificacao,
  type Detalhe, type Documento,
  type Filtros, type Filiais, type Pagina,
  type ResumoLista,
} from "../model/orcamento";
import { ErroOrcamento, mensagem, orcamentos, type Api } from "../services/orcamentos-http";
import { EditorOrcamento } from "./editor-orcamento";

export function OrcamentosScreen({
  conversaoHabilitada = false,
  filiais = [],
  clientesHabilitados = false,
  empresaId,
  filialId,
}: {
  conversaoHabilitada?: boolean;
  empresaId: string;
  filialId: string | null;
  filiais?: Filiais;
  clientesHabilitados?: boolean;
}) {
  const api = useMemo(
    () => orcamentos(empresaId, filialId, clientesHabilitados, conversaoHabilitada),
    [empresaId, filialId, clientesHabilitados, conversaoHabilitada],
  );
  return (
    <div className="space-y-6">
      <header>
        <PageTitle>Orçamentos</PageTitle>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          {api.somenteLeitura ? "Consulte propostas e versões emitidas das filiais ativas." : "Crie propostas comerciais e retome os rascunhos da equipe desta filial."}
        </p>
      </header>
      {api.somenteLeitura && (
        <Card className="p-5 sm:p-8">
          <EmptyState
            title="Selecione uma filial para criar ou alterar orçamentos"
            description=""
          />
        </Card>
      )}
      <Lista api={api} filiais={filiais} />
    </div>
  );
}
function Lista({ api, filiais }: { api: Api; filiais: Filiais }) {
  const notify = useToast();
  const [consulta, setConsulta] = useState<{pagina:number; filtros:Filtros}>({ pagina: 1, filtros:{} });
  const [resultado, setResultado] = useState<Pagina<ResumoLista> | string>();
  const [editor, setEditor] = useState<Detalhe | Documento | null>();
  const focoPendente = useRef<string | undefined>(undefined);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!resultado || !focoPendente.current) return;
    const linha = document.getElementById("abrir-" + focoPendente.current);
    (linha ?? titulo.current)?.focus();
    focoPendente.current = undefined;
  }, [resultado]);
  const [abrindo, setAbrindo] = useState<string>();
  const [erro, setErro] = useState("");
  useEffect(() => {
    let ativa = true;
    api.listar(consulta.pagina, consulta.filtros).then(
      (d) => {
        if (!ativa) return;
        const ultimaPagina = Math.max(1, Math.ceil(d.total / d.limite));
        if (consulta.pagina > ultimaPagina) {
          setConsulta({ ...consulta, pagina: ultimaPagina });
          return;
        }
        setResultado(d);
      },
      (e) => {
        if (ativa) setResultado(e instanceof ErroOrcamento && e.status === 400 ? "Confira os filtros e informe o CPF ou CNPJ completo, se preenchido." : mensagem(e));
      },
    );
    return () => {
      ativa = false;
    };
  }, [consulta, api]);
  function carregar(pagina: number, filtros = consulta.filtros) {
    setErro("");
    setResultado(undefined);
    setConsulta({ pagina, filtros });
  }
  function cancelado() {
    focoPendente.current = editor?.id;
    setEditor(undefined);
    carregar(consulta.pagina);
    notify({ type: "success", title: editor?.numero + " cancelado", message: "O histórico foi preservado." });
  }
  async function abrir(id: string) {
    setErro("");
    setAbrindo(id);
    try {
      setEditor(await api.consultar(id));
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setAbrindo(undefined);
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 tabIndex={-1} ref={titulo} className="text-lg font-semibold">{api.somenteLeitura ? "Todas as filiais ativas" : "Orçamentos da filial"}</h2>
        {!api.somenteLeitura && <Button
          disabled={!!abrindo}
          onClick={() => {
            setEditor(null);
            setErro("");
          }}
        >
          <Plus size={18} aria-hidden />
          Novo orçamento
        </Button>}
      </div>
      {erro && (
        <p role="alert" className="text-danger">
          {erro}
        </p>
      )}
      <Card className="overflow-hidden">
        <FiltrosOrcamentos filiais={api.somenteLeitura ? filiais : undefined} clientes={api.clientesHabilitados}
          bloqueado={!resultado || !!abrindo || editor !== undefined} buscar={(filtros) => carregar(1, filtros)} />
        {!resultado ? (
          <LoadingState message="Consultando orçamentos…" />
        ) : typeof resultado === "string" ? (
          <ErrorState
            description={resultado}
            onRetry={() => carregar(consulta.pagina)}
          />
        ) : !resultado.itens.length ? (
          <div className="p-5">
            <EmptyState
              title={Object.keys(consulta.filtros).length ? "Nenhum orçamento encontrado" : "Nenhum orçamento salvo"}
              description={Object.keys(consulta.filtros).length ? "Confira os filtros da pesquisa." : api.somenteLeitura ? "" : "Crie um orçamento para começar."}
            />
          </div>
        ) : (
          <>
            <Table>
              <TableCaption className="sr-only">
                {api.somenteLeitura ? "Orçamentos das filiais ativas" : "Orçamentos da filial"}
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Número</TableHead>
                  <TableHead>Criação</TableHead>
                  {api.somenteLeitura && <TableHead>Filial</TableHead>}
                  <TableHead mobileFullWidth>Cliente</TableHead>
                  <TableHead>Validade</TableHead>
                  <TableHead>Vendedor original</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead mobileRole="actions" className="text-right">
                    Ações
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resultado.itens.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-semibold">{r.numero}</TableCell>
                    <TableCell>
                      {new Date(r.criadoEm).toLocaleDateString("pt-BR", {
                        timeZone: "America/Sao_Paulo",
                      })}
                    </TableCell>
                    {api.somenteLeitura && <TableCell className="[overflow-wrap:anywhere]">{r.filial}</TableCell>}
                    <TableCell className="[overflow-wrap:anywhere]">{identificacao(r.cliente, r.clienteVinculado)}</TableCell>
                    <TableCell>{r.validadeAte ? new Date(r.validadeAte).toLocaleDateString("pt-BR", {timeZone:"America/Sao_Paulo"}) : "Sem validade"}</TableCell>
                    <TableCell>{r.vendedor ?? "Indisponível"}</TableCell>
                    <TableCell>{estadosOrcamento[r.estado]}
                      {r.versaoComercial ? <p>Versão {r.versaoComercial}</p> : <p>Edição {r.versao}</p>}
                      {r.revisaoAtiva && <p className="font-semibold">Revisão em elaboração</p>}
                    </TableCell>
                    <TableCell className="break-words tabular-nums">
                      {reais(r.total)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        id={"abrir-" + r.id}
                        aria-label={"Abrir " + r.numero}
                        variant="secondary"
                        loading={abrindo === r.id}
                        disabled={!!abrindo}
                        onClick={() => abrir(r.id)}
                      >
                        Abrir
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Paginacao resultado={resultado} carregar={carregar} bloqueada={!!abrindo} />
          </>
        )}
      </Card>
      {editor && "versaoComercial" in editor ? (
        <DocumentoEmitido voltarDaConversao={() => {
            focoPendente.current = editor.id;
            setEditor(undefined);
            carregar(consulta.pagina);
          }} cancelado={cancelado} documento={editor} api={api} fechar={() => setEditor(undefined)}
          abrir={(dados) => {setEditor(dados);carregar(consulta.pagina);}}
          descartada={() => {
            setEditor(undefined);
            carregar(consulta.pagina);
            notify({type:"success", title:"Revisão descartada", message:"A validade da proposta foi mantida."});
          }} />
      ) : editor && (api.somenteLeitura || editor.estado === "CANCELADO") ? (
        <Dialog open onOpenChange={(aberto) => { if (!aberto) setEditor(undefined); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editor.numero} · {editor.estado === "CANCELADO" ? "ORÇAMENTO CANCELADO" : "Rascunho"}</DialogTitle>
              <DialogDescription>{editor.estado === "CANCELADO" ? "Rascunho encerrado" : "Somente leitura"} · {editor.vendedor}</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
                <p>{identificacao(editor.cliente, editor.clienteVinculado)}</p>
                <ul>
                  {editor.itens.map((item) => (
                    <li key={item.produtoId}>{item.quantidade} × {item.nome} · {reais(item.precoUnitario)} por unidade</li>
                  ))}
                </ul>
                <p>Subtotal · {reais(editor.subtotal)}</p>
                <p>Frete estimado · {reais(editor.frete)}</p>
                <p className="font-semibold">Total · {reais(editor.total)}</p>
                <p className="whitespace-pre-wrap">{editor.observacoes}</p>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button onClick={() => setEditor(undefined)}>Voltar à lista</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : editor !== undefined && (
        <EditorOrcamento
          cancelado={cancelado}
          api={api}
          inicial={editor}
          exibir={(d) => {
            notify({ type: "success", title: d.numero + " emitido", message: "Versão comercial " + d.versaoComercial + " registrada." });
            setEditor(d);
            carregar(consulta.pagina);
          }}
          fechar={() => setEditor(undefined)}
          concluir={(d) => {
            setEditor(undefined);
            notify({
              type: "success",
              title: d.numero + " salvo",
              message: (editor?.revisaoAtiva ? "Revisão salva" : "Rascunho salvo") + " com total de " + reais(d.total) + ".",
            });
            carregar(editor ? consulta.pagina : 1);
          }}
        />
      )}
    </>
  );
}
