"use client";

import { useState, useEffect, type FormEvent } from "react";
import { rotuloCaixa } from "@/features/empresa/caixas/model/caixa";
import { gerarUuid } from "@/lib/uuid";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  orientacao,
  distribuir,
  UnidadeRepetida,
  type Origem,
  type Selecao,
  type Conferencia,
} from "../model/conferencia";
import { identificacao, reais } from "../model/orcamento";
import {
  ErroOrcamento,
  conferirProposta,
  confirmarConversao,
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
  const [selecao, selecionar] = useState<Selecao>();
  const [ciente, consentir] = useState(false);
  const [incerta, guardarChave] = useState<string>();
  const [vendaId, abrir] = useState<string>();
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
    if (!dados || ocupado || incerta) return;
    const campos = new FormData(e.currentTarget);
    falha("");
    aguardar(true);
    try {
      const escolha = {
        caixaId: String(campos.get("caixa")),
        distribuicao: distribuir(dados.itens, campos),
      };
      const resposta = await conferirProposta(
        { empresaId, filialId, id, versaoAtual, versaoComercial }, escolha,
      );
      atualizar(resposta);
      selecionar(resposta.apta ? escolha : undefined);
      consentir(false);
    } catch (e) {
      if (e instanceof ErroOrcamento && [401, 403, 404].includes(e.status))
        atualizar(undefined);
      falha(mensagemConferencia(e));
    } finally {
      aguardar(false);
    }
  }
  const semCliente = dados?.situacaoCliente === "SEM_ACESSO" || dados?.situacaoCliente === "INDISPONIVEL";
  async function confirmar() {
    if (ocupado || !dados?.apta || !selecao || (semCliente && !ciente)) return;
    const chave = incerta ?? gerarUuid();
    aguardar(true);
    falha("");
    try {
      const venda = await confirmarConversao(
        { empresaId, filialId, id, versaoAtual, versaoComercial }, selecao, chave, semCliente,
      );
      if (!venda.vendaId) throw new Error();
      abrir(venda.vendaId);
    } catch (e) {
      if (e instanceof ErroOrcamento && e.status < 500) {
        guardarChave(undefined);
        selecionar(undefined);
        consentir(false);
        if (e.status === 409) {
          try {
            atualizar(await conferirProposta({ empresaId, filialId, id, versaoAtual, versaoComercial }));
            falha("A proposta ou a disponibilidade mudou. Confira os dados atualizados antes de prosseguir.");
          } catch (consulta) {
            if (consulta instanceof ErroOrcamento && [401, 403, 404].includes(consulta.status)) {
              atualizar(undefined);
              falha(mensagemConferencia(consulta));
            } else {
              atualizar({ ...dados, apta: false });
              falha("Não foi possível atualizar os saldos. Confira a distribuição novamente antes de confirmar.");
            }
          }
        } else {
          atualizar(undefined);
          falha(mensagemConferencia(e));
        }
      } else {
        guardarChave(chave);
        falha("Resultado incerto. Recupere a venda com a mesma confirmação antes de iniciar outra tentativa.");
      }
    } finally {
      aguardar(false);
    }
  }
  if (vendaId) return (
    <div className="space-y-4">
      <p role="status">Venda aberta. Confira as reservas e conclua o pagamento no PDV.</p>
      <a className="inline-flex min-h-11 items-center font-semibold underline focus-visible:ring-2 focus-visible:ring-focus"
        href={`/app/vendas/nova?filialId=${filialId}&carrinho=${encodeURIComponent(vendaId)}`}>Abrir carrinho no PDV</a>
    </div>
  );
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
      <fieldset onChange={() => {
        if (dados.apta) atualizar({ ...dados, apta: false });
        selecionar(undefined);
        consentir(false);
      }} disabled={ocupado || !!incerta} className="min-w-0 space-y-4">
        <legend className="font-semibold">Caixa e distribuição</legend>
        <label className="block">
          Caixa da filial
          <select
            name="caixa"
            required
            className="flex min-h-11 w-full cursor-pointer items-center rounded-control border border-line bg-surface pr-8 pl-3 text-sm focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed"
          >
            <option value="">Selecione um caixa</option>
            {dados.caixas.map((c) => (
              <option key={c.id} value={c.id}>
                {rotuloCaixa(c.id)} · {new Date(c.abertaEm).toLocaleTimeString("pt-BR", {
                  hour: "2-digit", minute: "2-digit",
                })}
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
      {dados.apta && selecao ? (
        <div className="space-y-3">
          <p>Confirmar abre uma venda e reserva todos os itens. A proposta ficará bloqueada até o encerramento do atendimento.</p>
          {semCliente && <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" checked={ciente} disabled={ocupado || !!incerta}
              onChange={e => consentir(e.target.checked)} className="cursor-pointer disabled:cursor-not-allowed" />
            Prosseguir sem identificação do cliente
          </label>}
          <Button type="button" loading={ocupado} disabled={semCliente && !ciente} onClick={confirmar}>
            {incerta ? "Recuperar venda" : "Confirmar conversão"}
          </Button>
        </div>
      ) : <Button
        type="submit"
        size="lg"
        loading={ocupado}
        disabled={
          !dados.caixas.length ||
          dados.impedimentos.some((c) => c !== "DISTRIBUICAO" && c !== "CAIXA")
        }
      >
        Conferir distribuição
      </Button>}
    </form>
  );
}
