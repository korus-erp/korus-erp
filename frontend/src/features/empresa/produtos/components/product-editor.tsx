"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Label } from "@/components/ui/label";
import type { Categoria } from "../../categorias/model/categoria";
import type { Produto } from "../model/produto";
import { atributosProduto, produtoForm, produtoFormErrors, produtoFormInput, type ProdutoForm } from "../model/produto-input";
import { catalogoMutationMessage, salvarProduto } from "../services/catalogo-actions-service";
import { CatalogoRequestError } from "../services/catalogo-service";

const labels = { marca: "Marca", modelo: "Modelo", cor: "Cor", armazenamento: "Armazenamento", bateria: "Bateria", garantia: "Garantia", codigoBarras: "Código de barras" };

export function ProductEditor({ empresaId, filialId, produto, categorias, onClose, onSaved }: {
  empresaId: string; filialId: string; produto: Produto | null; categorias: readonly Categoria[];
  onClose: () => void; onSaved: (produto: Produto) => void;
}) {
  const notify = useToast();
  const router = useRouter();
  const [form, setForm] = useState(() => produtoForm(produto ?? undefined));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useFeedbackState<string | null>(null, "error");
  const [invalid, setInvalid] = useState<Partial<Record<keyof ProdutoForm, string>>>({});
  const guard = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guard.current) return;
    const input = produtoFormInput(form, !!produto);
    setInvalid(produtoFormErrors(form, !!produto));
    if (!input) {
      setError("Revise os campos destacados antes de salvar o produto.");
      return;
    }
    guard.current = true;
    setSaving(true);
    setError(null);
    try { onSaved(await salvarProduto(empresaId, filialId, produto?.id ?? null, input)); }
    catch (error) {
      if (error instanceof CatalogoRequestError && error.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setError(catalogoMutationMessage(error));
    } finally { guard.current = false; setSaving(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !guard.current) onClose(); }}>
    <DialogContent className="flex flex-col overflow-hidden sm:max-w-2xl"
      onOpenAutoFocus={() => { if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement; }}
      onCloseAutoFocus={(event) => {
        if (!returnFocus.current?.isConnected) { event.preventDefault(); document.getElementById("products-title")?.focus(); }
      }}>
      <DialogHeader className="shrink-0">
        <DialogTitle>{produto ? "Editar produto" : "Novo produto"}</DialogTitle>
        <DialogDescription>Dados e preços pertencem à filial selecionada. Atributos de aparelho são opcionais.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} aria-busy={saving} className="flex min-h-0 flex-col">
        <DialogBody className="korus-scrollbar min-h-0 overflow-y-auto space-y-4">
          {error && <p id="product-form-error" role="alert" className="text-sm text-danger">{error}</p>}
          <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2" aria-describedby={error ? "product-form-error" : undefined}>
            <div className="space-y-2"><Label htmlFor="product-stock-control">Controle de estoque *</Label>
              <select id="product-stock-control" className="select-control h-10 w-full" required disabled={!!produto}
                value={form.controleEstoque} aria-invalid={!!invalid.controleEstoque} aria-describedby="product-stock-control-help"
                onChange={(e) => setForm({ ...form, controleEstoque: e.target.value })}>
                <option value="">Selecione o controle</option><option value="QUANTIDADE">Por quantidade</option><option value="UNIDADES">Por unidades físicas</option>
              </select>
              <p id="product-stock-control-help" className="text-xs text-muted">{invalid.controleEstoque ?? "Escolha permanente. Unidades físicas permitem registrar identidades e IMEIs; o cadastro não representa entrada no estoque."}</p>
            </div>
            <div className="space-y-2"><Label htmlFor="product-name">Nome *</Label>
              <Input id="product-name" required aria-invalid={!!invalid.nome} aria-describedby={invalid.nome ? "product-nome-error" : undefined} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              {invalid.nome && <p id="product-nome-error" className="text-xs text-danger">{invalid.nome}</p>}</div>
            <div className="space-y-2"><Label htmlFor="product-category-edit">Categoria *</Label>
              <select id="product-category-edit" className="select-control h-10 w-full" required aria-invalid={!!invalid.categoriaId} aria-describedby={invalid.categoriaId ? "product-categoriaId-error" : undefined} value={form.categoriaId} onChange={(e) => setForm({ ...form, categoriaId: e.target.value })}>
                <option value="">Selecione uma categoria</option>
                {categorias.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}
              </select>{invalid.categoriaId && <p id="product-categoriaId-error" className="text-xs text-danger">{invalid.categoriaId}</p>}</div>
            {(["precoVenda", "precoCusto"] as const).map((key) => <div key={key} className="space-y-2">
              <Label htmlFor={`product-${key}`}>{key === "precoVenda" ? "Preço de venda (R$) *" : "Preço de custo (R$)"}</Label>
              <MoneyInput id={`product-${key}`} placeholder="R$ 0,00" required={key === "precoVenda"} aria-invalid={!!invalid[key]} aria-describedby={invalid[key] ? `product-${key}-error` : undefined} value={form[key]} onChange={(value) => setForm({ ...form, [key]: value })} />
              {invalid[key] && <p id={`product-${key}-error`} className="text-xs text-danger">{invalid[key]}</p>}
            </div>)}
            {atributosProduto.map((key) => <div key={key} className="space-y-2"><Label htmlFor={`product-${key}`}>{labels[key]}</Label>
              <Input id={`product-${key}`} maxLength={key === "bateria" || key === "garantia" ? 100 : undefined} aria-invalid={!!invalid[key]} aria-describedby={invalid[key] ? `product-${key}-error` : undefined} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              {invalid[key] && <p id={`product-${key}-error`} className="text-xs text-danger">{invalid[key]}</p>}
            </div>)}
            <div className="space-y-2"><Label htmlFor="product-condition-edit">Condição</Label>
              <select id="product-condition-edit" className="select-control h-10 w-full" value={form.condicao} onChange={(e) => setForm({ ...form, condicao: e.target.value })}>
                <option value="">Não informada</option><option value="NOVO">Novo</option><option value="SEMINOVO">Seminovo</option>
              </select></div>
          </fieldset>
          <p className="text-xs text-muted">Digite os preços em reais. Código de barras existente pode ser digitado ou lido por leitor que preencha o campo.</p>
        </DialogBody>
        <DialogFooter className="shrink-0"><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar produto"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
