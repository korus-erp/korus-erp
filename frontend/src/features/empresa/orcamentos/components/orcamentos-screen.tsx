"use client";

import { DocumentoEmitido } from "./documento-emitido";

import { useEffect, useState, useMemo } from "react";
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
  reais,
  identificacao,
  type Detalhe, type Documento,
  type Pagina,
  type ResumoLista,
} from "../model/orcamento";
import { mensagem, orcamentos, type Api } from "../services/orcamentos-http";
import { EditorOrcamento } from "./editor-orcamento";

export function OrcamentosScreen({
  clientesHabilitados = false,
  empresaId,
  filialId,
}: {
  empresaId: string;
  filialId: string | null;
  clientesHabilitados?: boolean;
}) {
  const api = useMemo(
    () => (filialId ? orcamentos(empresaId, filialId, clientesHabilitados) : null),
    [empresaId, filialId, clientesHabilitados],
  );
  return (
    <div className="space-y-6">
      <header>
        <PageTitle>Orçamentos</PageTitle>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Crie propostas comerciais e retome os rascunhos da equipe desta
          filial.
        </p>
      </header>
      {api ? (
        <Lista api={api} />
      ) : (
        <Card className="p-5 sm:p-8">
          <EmptyState
            title="Selecione uma filial para consultar orçamentos"
            description=""
          />
        </Card>
      )}
    </div>
  );
}
function Lista({ api }: { api: Api }) {
  const notify = useToast();
  const [consulta, setConsulta] = useState({ pagina: 1 });
  const [resultado, setResultado] = useState<Pagina<ResumoLista> | string>();
  const [editor, setEditor] = useState<Detalhe | Documento | null>();
  const [abrindo, setAbrindo] = useState<string>();
  const [erro, setErro] = useState("");
  useEffect(() => {
    let ativa = true;
    api.listar(consulta.pagina).then(
      (d) => {
        if (ativa) setResultado(d);
      },
      (e) => {
        if (ativa) setResultado(mensagem(e));
      },
    );
    return () => {
      ativa = false;
    };
  }, [consulta, api]);
  function carregar(pagina: number) {
    setResultado(undefined);
    setConsulta({ pagina });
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
        <h2 className="text-lg font-semibold">Orçamentos da filial</h2>
        <Button
          disabled={!!abrindo}
          onClick={() => {
            setEditor(null);
            setErro("");
          }}
        >
          <Plus size={18} aria-hidden />
          Novo orçamento
        </Button>
      </div>
      {erro && (
        <p role="alert" className="text-danger">
          {erro}
        </p>
      )}
      <Card className="overflow-hidden">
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
              title="Nenhum orçamento salvo"
              description="Crie um orçamento para começar."
            />
          </div>
        ) : (
          <>
            <Table>
              <TableCaption className="sr-only">
                Orçamentos da filial
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Número</TableHead>
                  <TableHead>Criação</TableHead>
                  <TableHead>Cliente</TableHead>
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
                    <TableCell>{identificacao(r.cliente, r.clienteVinculado)}</TableCell>
                    <TableCell>{r.vendedor ?? "Indisponível"}</TableCell>
                    <TableCell>{r.estado === "EMITIDO" ? "Emitido" : r.estado === "EXPIRADO" ? "Expirado" : "Rascunho"}
                      {r.versaoComercial && <p>Versão {r.versaoComercial}</p>}
                      {r.revisaoAtiva && <p className="font-semibold">Revisão em elaboração</p>}
                    </TableCell>
                    <TableCell className="break-words tabular-nums">
                      {reais(r.total)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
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
        <DocumentoEmitido documento={editor} api={api} fechar={() => setEditor(undefined)}
          abrir={(dados) => {setEditor(dados);carregar(consulta.pagina);}}
          descartada={() => {
            setEditor(undefined);
            carregar(consulta.pagina);
            notify({type:"success", title:"Revisão descartada", message:"A validade da proposta foi mantida."});
          }} />
      ) : editor !== undefined && (
        <EditorOrcamento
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
