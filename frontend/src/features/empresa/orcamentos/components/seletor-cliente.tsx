import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ClienteForm } from "@/features/empresa/clientes/components/cliente-form";
import { selecionarCadastro, type ClienteSelecao } from "@/features/empresa/clientes/model/cliente";
import {
  cadastrarCliente,
  ClientesRequestError,
  selecionarCliente,
} from "@/features/empresa/clientes/services/clientes-http";
import { documentoClienteValido } from "@/features/empresa/model/documento-cliente";
import { identificacao } from "../model/orcamento";
import type { Api } from "../services/orcamentos-http";

type Props = {
  contexto: Api["contextoClientes"];
  cliente: ClienteSelecao | null;
  vinculado: boolean;
  escolher: (cliente: ClienteSelecao | null) => void;
};

export function SeletorCliente({ contexto, cliente, vinculado, escolher }: Props) {
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [cadastro, setCadastro] = useState(false);
  const [documento, setDocumento] = useState("");
  const [resultado, setResultado] = useState<ClienteSelecao | null>();
  const [erro, setErro] = useState("");

  function abrir(valor: boolean) {
    if (ocupado) return;
    setAberto(valor);
    setCadastro(false);
    setDocumento("");
    setResultado(undefined);
    setErro("");
  }
  function vincular(selecao: ClienteSelecao) {
    escolher(selecao);
    setAberto(false);
  }
  async function buscar(event: FormEvent) {
    event.preventDefault();
    if (!contexto || ocupado) return;
    setResultado(undefined);
    if (!documentoClienteValido(documento.trim())) {
      setErro("Informe um CPF ou CNPJ válido.");
      return;
    }
    setOcupado(true);
    setErro("");
    try {
      setResultado((await selecionarCliente(contexto, documento.trim())).cliente);
    } catch (error) {
      if (error instanceof ClientesRequestError && error.code === "MODULE_DISABLED")
        setErro("O módulo Clientes está indisponível nesta sessão.");
      else if (error instanceof ClientesRequestError && error.status === 401)
        setErro("Entre novamente para continuar.");
      else if (error instanceof ClientesRequestError && error.status === 403)
        setErro("Seu acesso atual não permite consultar clientes.");
      else setErro("Não foi possível localizar o cliente. Tente novamente.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Cliente (opcional)</h3>
      <p className="break-words text-sm" aria-live="polite">
        {identificacao(cliente, vinculado)}
      </p>
      {vinculado && !cliente && (
        <p className="text-sm text-muted">
          Você pode salvar o rascunho. Para emitir, recupere o acesso a Clientes ou remova o
          vínculo.
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {contexto && (
          <Dialog open={aberto} onOpenChange={abrir}>
            <DialogTrigger asChild>
              <Button variant="secondary">
                {vinculado ? "Trocar cliente" : "Identificar cliente"}
              </Button>
            </DialogTrigger>
            <DialogContent closeDisabled={ocupado}>
              <DialogHeader>
                <DialogTitle>{cadastro ? "Novo cliente" : "Localizar cliente"}</DialogTitle>
                <DialogDescription>
                  {cadastro
                    ? "Salvar cria o cadastro na empresa e seleciona o cliente nesta proposta."
                    : "Pesquise pelo documento completo em todas as filiais da empresa."}
                </DialogDescription>
              </DialogHeader>
              {cadastro ? (
                <ClienteForm
                  documentoInicial={documento.trim()}
                  fechar={() => setCadastro(false)}
                  onOcupado={setOcupado}
                  salvar={async (dados, informado) => {
                    try {
                      const salvo = await cadastrarCliente(contexto, {
                        nome: null,
                        telefone: null,
                        endereco: null,
                        ...dados,
                        documento: informado,
                      });
                      vincular(selecionarCadastro(salvo));
                    } catch (error) {
                      if (error instanceof ClientesRequestError && error.status === 409) {
                        setDocumento(informado);
                        setResultado(undefined);
                      }
                      throw error;
                    }
                  }}
                />
              ) : (
                <form onSubmit={buscar}>
                  <DialogBody className="space-y-3">
                    <Label htmlFor="documento-cliente">CPF ou CNPJ</Label>
                    <Input
                      id="documento-cliente"
                      autoComplete="off"
                      maxLength={32}
                      value={documento}
                      disabled={ocupado}
                      aria-invalid={!!erro}
                      aria-describedby={erro ? "erro-cliente" : undefined}
                      onChange={(e) => {
                        setDocumento(e.target.value);
                        setResultado(undefined);
                        setErro("");
                      }}
                    />
                    {erro && (
                      <p id="erro-cliente" role="alert" className="text-danger">
                        {erro}
                      </p>
                    )}
                    <p role="status" className="break-words">
                      {resultado === null
                        ? "Cliente não encontrado."
                        : resultado && identificacao(resultado, true)}
                    </p>
                  </DialogBody>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={ocupado}
                      onClick={() => abrir(false)}
                    >
                      Cancelar
                    </Button>
                    {resultado === undefined ? (
                      <Button type="submit" loading={ocupado}>
                        Localizar
                      </Button>
                    ) : resultado ? (
                      <Button type="button" onClick={() => vincular(resultado)}>
                        Vincular cliente
                      </Button>
                    ) : (
                      <Button type="button" onClick={() => setCadastro(true)}>
                        Cadastrar cliente
                      </Button>
                    )}
                  </DialogFooter>
                </form>
              )}
            </DialogContent>
          </Dialog>
        )}
        {vinculado && (
          <Button variant="ghost" onClick={() => escolher(null)}>
            Remover cliente
          </Button>
        )}
      </div>
    </section>
  );
}
