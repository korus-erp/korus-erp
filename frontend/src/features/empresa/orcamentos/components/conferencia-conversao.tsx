"use client";

import { useState, useEffect, type FormEvent } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  orientacao,
  distribuir,
  UnidadeRepetida,
  type Origem,
  type Conferencia,
} from "../model/conferencia";
import { identificacao, reais } from "../model/orcamento";
import {
  ErroOrcamento,
  conferirProposta,
  mensagem,
} from "../services/orcamentos-http";

function mensagemConferencia(erro: unknown) {
  if (erro instanceof UnidadeRepetida) return erro.message;
  if (erro instanceof ErroOrcamento && erro.code === "MODULE_DISABLED")
    return "Um módulo necessário para conferir a proposta está indisponível.";
  return mensagem(erro);
}

export function ConferenciaConversao(origem: Origem) {
  return <Formulario key={JSON.stringify(origem)} {...origem} />;
}

function Formulario({
  empresaId,
  filialId,
  id,
  versaoAtual,
  versaoComercial,
}: Origem) {
  const [dados, atualizar] = useState<Conferencia>();
  const [erro, falha] = useState("");
  const [ocupado, aguardar] = useState(false);
  const [tentativa, repetir] = useState(0);

  useEffect(() => {
    let ativo = true;
    conferirProposta({ empresaId, filialId, id, versaoAtual, versaoComercial })
      .then((resposta) => {
        if (ativo) atualizar(resposta);
      })
      .catch((e) => {
        if (ativo) falha(mensagemConferencia(e));
      });
    return () => {
      ativo = false;
    };
  }, [empresaId, filialId, id, versaoAtual, versaoComercial, tentativa]);

  async function conferir(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dados || ocupado) return;
    const campos = new FormData(e.currentTarget);
    falha("");
    aguardar(true);
    try {
      atualizar(
        await conferirProposta(
          { empresaId, filialId, id, versaoAtual, versaoComercial },
          {
            caixaId: String(campos.get("caixa")),
            distribuicao: distribuir(dados.itens, campos),
          },
        ),
      );
    } catch (e) {
      if (e instanceof ErroOrcamento && [401, 403, 404].includes(e.status))
        atualizar(undefined);
      falha(mensagemConferencia(e));
    } finally {
      aguardar(false);
    }
  }
  if (!dados)
    return erro ? (
      <div role="alert">
        {erro}{" "}
        <Button
          onClick={() => {
            falha("");
            repetir((n) => n + 1);
          }}
        >
          Tentar novamente
        </Button>
      </div>
    ) : (
      <p role="status">Consultando proposta e saldos…</p>
    );

  return (
    <form
      onSubmit={conferir}
      aria-busy={ocupado}
      className="space-y-4 text-ink [overflow-wrap:anywhere]"
      onChange={() => {
        if (dados.apta) atualizar({ ...dados, apta: false });
      }}
    >
      <h2 className="text-lg font-semibold">
        {dados.numero} · Versão {dados.versaoComercial}
      </h2>
      <p>
        Validade{" "}
        {new Date(dados.validadeAte).toLocaleDateString("pt-BR", {
          timeZone: "America/Sao_Paulo",
        })}{" "}
        · Frete {reais(dados.frete)} · Total {reais(dados.total)}
      </p>
      <p>
        {dados.situacaoCliente === "SEM_ACESSO"
          ? "Sem acesso a Clientes. Revise a proposta ou prossiga sem identificação."
          : dados.situacaoCliente === "INDISPONIVEL"
            ? "Cadastro indisponível. Revise a proposta ou prossiga sem identificação."
            : identificacao(dados.cliente, !!dados.cliente)}
      </p>
      <fieldset disabled={ocupado} className="min-w-0 space-y-4">
        <legend className="font-semibold">Caixa e distribuição</legend>
        <label className="block">
          Caixa da filial
          <select
            name="caixa"
            required
            className="block min-h-11 w-full cursor-pointer rounded-control border border-line bg-surface px-3 focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed"
          >
            <option value="">Selecione um caixa</option>
            {dados.caixas.map((c, n) => (
              <option key={c.id} value={c.id}>
                Caixa {n + 1} · aberto em{" "}
                {new Date(c.abertaEm).toLocaleString("pt-BR")}
              </option>
            ))}
          </select>
        </label>
        {dados.itens.map((i) => (
          <fieldset
            key={i.produtoId}
            className="min-w-0 space-y-2 rounded-card border border-line p-4"
          >
            <legend className="font-semibold">{i.nome}</legend>
            <p>
              Solicitado: {i.quantidade} · Disponível: {i.disponivel}
            </p>
            <p>
              Unitário {reais(i.precoUnitario)} · Total {reais(i.total)}
            </p>
            <p>
              {i.precoAtual
                ? "Catálogo " + reais(i.precoAtual)
                : "Produto indisponível"}
              {i.divergente && " · Preço diferente da proposta"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {i.locais.map((l) => (
                <div key={l.localId}>
                  <p>
                    {l.descricao} · {l.disponivel} disponíveis
                  </p>
                  {i.controle === "UNIDADES" ? (
                    l.unidades.map((u) => (
                      <label
                        key={u}
                        className="flex min-h-11 cursor-pointer items-center gap-2"
                      >
                        <input
                          type="checkbox"
                          name={i.produtoId + l.localId}
                          value={u}
                          className="cursor-pointer focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed"
                        />
                        <span>Unidade {u}</span>
                      </label>
                    ))
                  ) : (
                    <label>
                      {i.nome} · {l.descricao}
                      <Input
                        type="number"
                        name={i.produtoId + l.localId}
                        min={0}
                        step={1}
                        max={l.disponivel}
                      />
                    </label>
                  )}
                </div>
              ))}
            </div>
          </fieldset>
        ))}
      </fieldset>
      {erro && <p role="alert">{erro}</p>}
      <div role="status">
        {dados.impedimentos.map((c) => (
          <p key={c}>{orientacao[c] ?? "Proposta indisponível."}</p>
        ))}
        {dados.apta && !erro && (
          <p>Distribuição conferida. Nenhum item foi reservado.</p>
        )}
      </div>
      <Button
        type="submit"
        size="lg"
        loading={ocupado}
        disabled={
          !dados.caixas.length ||
          dados.impedimentos.some((c) => c !== "DISTRIBUICAO" && c !== "CAIXA")
        }
      >
        Conferir distribuição
      </Button>
    </form>
  );
}
