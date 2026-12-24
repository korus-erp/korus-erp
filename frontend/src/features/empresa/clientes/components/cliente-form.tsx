"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MaskedInput, formatMask } from "@/components/ui/masked-input";
import { Label } from "@/components/ui/label";
import { documentoClienteValido } from "@/features/empresa/model/documento-cliente";
import {
  alteracoesCliente,
  campoDeErroCliente,
  dadosFormCliente,
  documentoFormatado,
  ufs,
  type ClienteDetalhe,
  type ClienteEditavel,
} from "../model/cliente";
import { ClientesRequestError } from "../services/clientes-http";

export function ClienteForm({
  cliente,
  documentoInicial = "",
  salvar,
  revisar,
  fechar,
  onOcupado,
}: {
  cliente?: ClienteDetalhe;
  documentoInicial?: string;
  salvar: (dados: Partial<ClienteEditavel>, documento: string, versao?: number) => Promise<void>;
  revisar?: (id: string) => Promise<ClienteDetalhe>;
  fechar: () => void;
  onOcupado: (valor: boolean) => void;
}) {
  const uid = useId();
  const [temEndereco, setTemEndereco] = useState(!!cliente?.endereco);
  const [semNumero, setSemNumero] = useState(cliente?.endereco?.numero === null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<{ mensagem: string; campo?: string; conflito?: boolean }>();
  const [versao, setVersao] = useState(cliente?.versao);
  const [atual, setAtual] = useState<ClienteDetalhe>();
  const [versaoRevisada, setVersaoRevisada] = useState<ClienteDetalhe>();
  const [documentoDigitado, setDocumentoDigitado] = useState(
    cliente ? documentoFormatado(cliente) : documentoInicial,
  );
  const [telefoneDigitado, setTelefoneDigitado] = useState(cliente?.telefone ?? "");
  const pendente = useRef(false);
  const endereco = cliente?.endereco;
  const campo = (nome: string) => ({
    id: uid + nome,
    name: nome,
    "aria-invalid": erro?.campo === nome,
    "aria-describedby": erro?.campo === nome ? uid + "erro" : undefined,
  });

  async function gravar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendente.current) return;
    const form = event.currentTarget;
    const valores = Object.fromEntries(new FormData(form));
    const documento = String(valores.documento ?? "").trim();
    const { dados, erro: invalido } = dadosFormCliente(valores, temEndereco, semNumero);
    const erroCampo =
      !cliente && !documentoClienteValido(documento)
        ? { campo: "documento", mensagem: "Informe um CPF ou CNPJ válido." }
        : invalido;
    if (erroCampo) {
      setErro(erroCampo);
      const input = form.elements.namedItem(erroCampo.campo);
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    const alteracoes = cliente ? alteracoesCliente(dados, cliente, versaoRevisada) : dados;
    pendente.current = true;
    setOcupado(true);
    onOcupado(true);
    setErro(undefined);
    try {
      await salvar(alteracoes, documento, versao);
    } catch (error) {
      const status = error instanceof ClientesRequestError ? error.status : null;
      if (status === 409)
        setErro(
          cliente
            ? {
                conflito: true,
                mensagem:
                  "O cadastro mudou. Compare a versão atual com seus dados antes de salvar.",
              }
            : {
                campo: "documento",
                mensagem:
                  "Já existe um cliente com esse documento. Localize-o pela busca de CPF ou CNPJ.",
              },
        );
      else if (status === 400 && error instanceof ClientesRequestError) {
        const campo = campoDeErroCliente(error.message);
        setErro({
          campo,
          mensagem: campo
            ? error.message
            : "Confira os dados de identificação, contato e endereço.",
        });
      } else if (error instanceof ClientesRequestError && error.code === "MODULE_DISABLED")
        setErro({ mensagem: "O módulo Clientes está indisponível nesta sessão." });
      else if (status === 401)
        setErro({ mensagem: "Entre novamente para continuar." });
      else if (status === 403)
        setErro({ mensagem: "Seu acesso atual não permite salvar este cadastro." });
      else setErro({ mensagem: "Não foi possível salvar o cadastro. Tente novamente." });
    } finally {
      pendente.current = false;
      setOcupado(false);
      onOcupado(false);
    }
  }

  async function carregarVersao() {
    if (!cliente || !revisar || pendente.current) return;
    pendente.current = true;
    setOcupado(true);
    onOcupado(true);
    try {
      setAtual(await revisar(cliente.id));
    } catch {
      setErro({
        conflito: true,
        mensagem: "Não foi possível consultar a versão atual. Tente novamente.",
      });
    } finally {
      setOcupado(false);
      onOcupado(false);
      pendente.current = false;
    }
  }

  return (
    <form onSubmit={gravar} noValidate aria-busy={ocupado}>
      <DialogBody className="space-y-4">
        <fieldset disabled={ocupado} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={uid + "documento"}>CPF ou CNPJ</Label>
              <Input
                {...campo("documento")}
                value={documentoDigitado}
                onChange={(event) => setDocumentoDigitado(event.target.value)}
                onBlur={() => {
                  const valor = documentoDigitado.trim();
                  if (documentoClienteValido(valor)) {
                    const cpf = /^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(valor);
                    setDocumentoDigitado(formatMask(valor, cpf ? "cpf" : "cnpj"));
                  }
                }}
                readOnly={!!cliente}
                required
                maxLength={32}
                autoComplete="off"
              />
            </div>
            <div>
              <Label htmlFor={uid + "nome"}>Nome ou razão social</Label>
              <Input
                {...campo("nome")}
                defaultValue={cliente?.nome ?? ""}
                maxLength={120}
                autoComplete="off"
              />
            </div>
            <div>
              <Label htmlFor={uid + "telefone"}>Telefone com DDD</Label>
              <MaskedInput
                {...campo("telefone")}
                mask="phone"
                type="tel"
                value={telefoneDigitado}
                onChange={setTelefoneDigitado}
                autoComplete="off"
              />
            </div>
          </div>
          <Label className="flex min-h-11 items-center gap-2">
            <Checkbox
              checked={temEndereco}
              onChange={(event) => setTemEndereco(event.target.checked)}
            />
            Informar endereço
          </Label>
          <div hidden={!temEndereco}>
            <fieldset disabled={!temEndereco} className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Endereço</legend>
              <div>
                <Label htmlFor={uid + "cep"}>CEP</Label>
                <Input
                  {...campo("cep")}
                  defaultValue={endereco?.cep}
                  required
                  pattern="[0-9]{5}-?[0-9]{3}"
                  maxLength={9}
                  inputMode="numeric"
                />
              </div>
              <div>
                <Label htmlFor={uid + "logradouro"}>Logradouro</Label>
                <Input
                  {...campo("logradouro")}
                  defaultValue={endereco?.logradouro}
                  required
                  maxLength={120}
                />
              </div>
              <div>
                <Label htmlFor={uid + "numero"}>Número</Label>
                <Input
                  {...campo("numero")}
                  defaultValue={endereco?.numero ?? ""}
                  disabled={semNumero}
                  required={!semNumero}
                  maxLength={20}
                />
                <Label className="flex min-h-11 items-center gap-2">
                  <Checkbox
                    checked={semNumero}
                    onChange={(event) => setSemNumero(event.target.checked)}
                  />
                  Sem número
                </Label>
              </div>
              <div>
                <Label htmlFor={uid + "complemento"}>Complemento</Label>
                <Input
                  {...campo("complemento")}
                  defaultValue={endereco?.complemento ?? ""}
                  maxLength={120}
                />
              </div>
              <div>
                <Label htmlFor={uid + "bairro"}>Bairro</Label>
                <Input
                  {...campo("bairro")}
                  defaultValue={endereco?.bairro}
                  required
                  maxLength={80}
                />
              </div>
              <div>
                <Label htmlFor={uid + "cidade"}>Cidade</Label>
                <Input
                  {...campo("cidade")}
                  defaultValue={endereco?.cidade}
                  required
                  maxLength={80}
                />
              </div>
              <div>
                <Label htmlFor={uid + "uf"}>UF</Label>
                <select
                  {...campo("uf")}
                  defaultValue={endereco?.uf ?? ""}
                  required
                  className="min-h-10 w-full rounded-control border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-primary-strong"
                >
                  <option value="">Selecione</option>
                  {ufs.map((uf) => (
                    <option key={uf}>{uf}</option>
                  ))}
                </select>
              </div>
            </fieldset>
          </div>
        </fieldset>
        {erro && (
          <p id={uid + "erro"} role="alert" className="text-sm text-danger">
            {erro.mensagem}
          </p>
        )}
        {erro?.conflito && !atual && (
          <Button
            type="button"
            variant="secondary"
            loading={ocupado}
            onClick={() => void carregarVersao()}
          >
            Revisar cadastro atual
          </Button>
        )}
        {erro?.conflito && atual && (
          <div className="space-y-2 rounded-control border border-line p-3">
            <p className="text-sm font-semibold">Dados atuais</p>
            <p className="text-sm">
              {atual.nome ?? "Nome não informado"} · {atual.telefone ?? "Telefone não informado"}
            </p>
            <p className="text-sm">
              {atual.endereco
                ? [
                    atual.endereco.logradouro,
                    atual.endereco.numero ?? "Sem número",
                    atual.endereco.complemento,
                    atual.endereco.bairro,
                    atual.endereco.cidade,
                    atual.endereco.uf,
                    atual.endereco.cep,
                  ]
                    .filter(Boolean)
                    .join(", ")
                : "Endereço não informado"}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setVersao(atual.versao);
                setVersaoRevisada(atual);
                setErro(undefined);
                setAtual(undefined);
              }}
            >
              Usar versão atual
            </Button>
          </div>
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={fechar} disabled={ocupado}>
          Cancelar
        </Button>
        <Button type="submit" loading={ocupado} disabled={erro?.conflito}>
          Salvar cliente
        </Button>
      </DialogFooter>
    </form>
  );
}
