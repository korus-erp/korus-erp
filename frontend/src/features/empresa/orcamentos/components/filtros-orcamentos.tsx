import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Filtros, Filiais } from "../model/orcamento";

const estilo =
  "h-11 w-full min-w-0 cursor-pointer rounded-md border border-line bg-surface px-3 text-sm focus-visible:outline-2 disabled:cursor-not-allowed";

export function FiltrosOrcamentos({
  filiais,
  clientes,
  bloqueado,
  buscar,
}: {
  filiais?: Filiais;
  clientes: boolean;
  bloqueado: boolean;
  buscar: (filtros: Filtros) => void;
}) {
  return (
    <form
      method="post"
      autoComplete="off"
      className="space-y-4 border-b border-line p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (bloqueado) return;
        const dados = new FormData(event.currentTarget);
        buscar(
          Object.fromEntries(
            Array.from(dados.entries()).filter(([, valor]) =>
              String(valor).trim(),
            ),
          ),
        );
      }}
    >
      <fieldset
        disabled={bloqueado}
        className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <legend className="sr-only">Filtrar orçamentos</legend>
        <div className="space-y-2">
          <Label htmlFor="orc-numero">Número do orçamento</Label>
          <Input
            id="orc-numero"
            name="numero"
            placeholder="ORC-000001"
            maxLength={23}
          />
        </div>
        {clientes && (
          <>
            <div className="space-y-2">
              <Label htmlFor="orc-nome">Nome do cliente</Label>
              <Input id="orc-nome" name="nome" maxLength={200} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="orc-documento">CPF ou CNPJ do cliente</Label>
              <Input id="orc-documento" name="documento" maxLength={32} />
            </div>
          </>
        )}
        <div className="space-y-2">
          <Label htmlFor="orc-vendedor">Vendedor original</Label>
          <Input id="orc-vendedor" name="vendedor" maxLength={200} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="orc-estado">Situação</Label>
          <select id="orc-estado" name="estado" className={estilo}>
            <option value="">Todas as situações</option>
            <option value="RASCUNHO">Rascunho</option>
            <option value="EMITIDO">Emitido</option>
            <option value="EXPIRADO">Expirado</option>
            <option value="CANCELADO">Cancelado</option>
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="orc-criacao">Data de criação</Label>
          <Input id="orc-criacao" name="criacao" type="date" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="orc-validade">Data de validade</Label>
          <Input id="orc-validade" name="validade" type="date" />
        </div>
        {filiais && (
          <div className="space-y-2">
            <Label htmlFor="orc-filial">Filial</Label>
            <select id="orc-filial" name="filialId" className={estilo}>
              <option value="">Todas as filiais ativas</option>
              {filiais.map(({ id, nome }) => (
                <option key={id} value={id}>
                  {nome}
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="submit" disabled={bloqueado}>
          Buscar
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={bloqueado}
          onClick={(event) => {
            event.currentTarget.form?.reset();
            buscar({});
          }}
        >
          Limpar filtros
        </Button>
      </div>
    </form>
  );
}
