export type DocumentoCliente = { cpf: string | null; cnpj: string | null };

export type ClienteSelecao = { id: string; nome: string | null; documento: string };

export function selecionarCadastro({ id, nome, cpf, cnpj }: ClienteDetalhe): ClienteSelecao {
  const documento = cpf ? "***.***.***-" + cpf.slice(-2) : "**.***.***/****-" + cnpj!.slice(-2);
  return { id, nome, documento };
}

export type ClienteResumo = DocumentoCliente & {
  id: string;
  nome: string | null;
  bairro: string | null;
};

export type EnderecoCliente = {
  cep: string;
  logradouro: string;
  numero: string | null;
  complemento: string | null;
  bairro: string;
  cidade: string;
  uf: string;
};

export type ClienteDetalhe = Omit<ClienteResumo, "bairro"> & {
  telefone: string | null;
  endereco: EnderecoCliente | null;
  versao: number;
};

export type ConsultaClientes = { busca: string; pagina: number; documento?: string };

export type PaginaClientes = {
  itens: ClienteResumo[];
  total: number;
  pagina: number;
  limite: number;
};

export type ClienteEditavel = {
  nome: string | null;
  telefone: string | null;
  endereco: EnderecoCliente | null;
};

export const ufs = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export function documentoFormatado(cliente: DocumentoCliente) {
  if (cliente.cpf) return cliente.cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return cliente.cnpj?.replace(/^(.{2})(.{3})(.{3})(.{4})(\d{2})$/, "$1.$2.$3/$4-$5") ?? "";
}

export function pareceDadoCadastral(valor: string) {
  const termo = valor.trim();
  return (
    /(?:^|[^\p{L}\d])(?:\d{10,14}|\d{3}\.\d{3}\.\d{3}-\d{2}|[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2}|\(?\d{2}\)?[ .-]?\d{4,5}-?\d{4})(?=$|[^\p{L}\d])/iu.test(
      termo,
    ) || /^[A-Z0-9]{12}\d{2}$/i.test(termo)
  );
}
export function consultaInicial(params: URLSearchParams): ConsultaClientes {
  const raw = params.get("pagina");
  const pagina = raw && /^[1-9]\d{0,5}$/.test(raw) ? Math.min(100_000, Number(raw)) : 1;
  const busca = (params.get("busca") ?? "").trim().slice(0, 120);
  return { busca: pareceDadoCadastral(busca) ? "" : busca, pagina };
}

export function filtrosClientes({ busca, pagina }: ConsultaClientes) {
  const params = new URLSearchParams();
  if (busca) params.set("busca", busca);
  if (pagina > 1) params.set("pagina", String(pagina));
  return params;
}

export function paginaBuscaExata(cliente: ClienteDetalhe | null, busca: string): PaginaClientes {
  const trecho = new RegExp(busca.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu");
  const itens: ClienteResumo[] = [];
  if (cliente && (!busca || (cliente.nome && trecho.test(cliente.nome)))) {
    itens.push({
      id: cliente.id,
      cpf: cliente.cpf,
      cnpj: cliente.cnpj,
      nome: cliente.nome,
      bairro: cliente.endereco?.bairro ?? null,
    });
  }
  return { itens, total: itens.length, pagina: 1, limite: 1 };
}

export type ValoresFormCliente = Record<string, FormDataEntryValue>;
export type ErroFormCliente = { campo: string; mensagem: string };

export function dadosFormCliente(
  valores: ValoresFormCliente,
  temEndereco: boolean,
  semNumero: boolean,
): { dados: ClienteEditavel; erro?: ErroFormCliente } {
  const valor = (nome: string) => String(valores[nome] ?? "").trim();
  const telefone = valor("telefone").replace(/[() .-]/g, "");
  const dados: ClienteEditavel = {
    nome: valor("nome") || null,
    telefone: telefone || null,
    endereco: temEndereco
      ? {
          cep: valor("cep").replace("-", ""),
          logradouro: valor("logradouro"),
          numero: semNumero ? null : valor("numero"),
          complemento: valor("complemento") || null,
          bairro: valor("bairro"),
          cidade: valor("cidade"),
          uf: valor("uf"),
        }
      : null,
  };
  if (telefone && !/^[1-9]\d{9,10}$/.test(telefone))
    return {
      dados,
      erro: { campo: "telefone", mensagem: "Informe um telefone com DDD e 10 ou 11 dígitos." },
    };
  if (!dados.endereco) return { dados };
  const { cep, logradouro, numero, bairro, cidade, uf } = dados.endereco;
  const campos = [
    ["cep", /^\d{8}$/.test(cep), "Informe um CEP de oito dígitos."],
    ["logradouro", !!logradouro, "Informe o logradouro."],
    ["numero", numero !== "", "Informe o número ou marque Sem número."],
    ["bairro", !!bairro, "Informe o bairro."],
    ["cidade", !!cidade, "Informe a cidade."],
    ["uf", ufs.some((item) => item === uf), "Selecione a UF."],
  ] as const;
  const invalido = campos.find(([, valido]) => !valido);
  return { dados, erro: invalido ? { campo: invalido[0], mensagem: invalido[2] } : undefined };
}

export function alteracoesCliente(
  dados: ClienteEditavel,
  original: ClienteEditavel,
  revisado?: ClienteEditavel,
): Partial<ClienteEditavel> {
  const alteracoes: Partial<ClienteEditavel> = {};
  if (dados.nome !== original.nome) alteracoes.nome = dados.nome;
  if (dados.telefone !== original.telefone) alteracoes.telefone = dados.telefone;
  const { endereco } = dados;
  const anterior = original.endereco;
  if (!endereco || !anterior) {
    if (endereco !== anterior) alteracoes.endereco = endereco;
    return alteracoes;
  }
  const campos = (Object.keys(endereco) as (keyof EnderecoCliente)[]).filter(
    (campo) => endereco[campo] !== anterior[campo],
  );
  if (campos.length)
    alteracoes.endereco = {
      ...(revisado?.endereco ?? anterior),
      ...Object.fromEntries(campos.map((campo) => [campo, endereco[campo]])),
    };
  return alteracoes;
}

export function campoDeErroCliente(mensagem: string) {
  const rotulos: Record<string, string> = {
    documento: "documento",
    "nome ou razão social": "nome",
    telefone: "telefone",
    CEP: "cep",
    logradouro: "logradouro",
    número: "numero",
    complemento: "complemento",
    bairro: "bairro",
    cidade: "cidade",
    UF: "uf",
  };
  const campo = /^Campo inválido: (.+)\.$/.exec(mensagem)?.[1];
  return campo ? rotulos[campo] : undefined;
}
