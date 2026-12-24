import { useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { reais, type Produto, type Pagina } from "../model/orcamento";
import { mensagem, type Api } from "../services/orcamentos-http";

export function SeletorProdutos({
  api,
  adicionar,
  aoConsultar,
}: {
  api: Api;
  adicionar: (p: Produto) => void;
  aoConsultar: (produtos: Produto[]) => void;
}) {
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [resultado, setResultado] = useState<Pagina<Produto>>();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  async function buscar(texto: string, pagina = 1) {
    if (ocupado) return;
    setOcupado(true);
    setErro("");
    setResultado(undefined);
    try {
      const paginaProdutos = await api.buscar(texto, pagina);
      setResultado(paginaProdutos);
      aoConsultar(paginaProdutos.itens);
      setTermo(texto);
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="space-y-3 rounded-card border border-line">
      <form
        className="flex flex-wrap items-end gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void buscar(busca);
        }}
      >
        <div className="min-w-0 flex-1 basis-48 space-y-2">
          <Label htmlFor="buscar-produto">Produto do catálogo</Label>
          <Input
            id="buscar-produto"
            type="search"
            maxLength={200}
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome"
          />
        </div>
        <Button type="submit" loading={ocupado}>
          Buscar
        </Button>
        <Button
          variant="ghost"
          disabled={ocupado}
          onClick={() => {
            setBusca("");
            void buscar("");
          }}
        >
          Limpar filtros
        </Button>
      </form>
      {erro && (
        <p role="alert" className="px-4 pb-4 text-danger">
          {erro}
        </p>
      )}
      {resultado &&
        (resultado.total === 0 ? (
          <p role="status" className="px-4 pb-4">
            Nenhum produto encontrado.
          </p>
        ) : (
          <>
            <Table>
              <TableCaption className="sr-only">
                Produtos encontrados
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead>Unitário</TableHead>
                  <TableHead mobileRole="actions" className="text-right">
                    Ações
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resultado.itens.map((p) => (
                  <TableRow key={p.produtoId}>
                    <TableCell>{p.nome}</TableCell>
                    <TableCell>{reais(p.precoUnitario)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="secondary"
                        aria-label={"Adicionar " + p.nome}
                        onClick={() => adicionar(p)}
                      >
                        Adicionar
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Paginacao resultado={resultado} carregar={(pagina) => buscar(termo, pagina)} />
          </>
        ))}
    </section>
  );
}
