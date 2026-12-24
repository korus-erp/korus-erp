import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Requisicao = {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  header: { key: string; value: string }[];
  url: {
    raw: string;
    query: { key: string; value: string; disabled?: boolean }[];
  };
  body?: { raw: string };
};
type Item = {
  name: string;
  item?: Item[];
  request: Requisicao;
  response: {
    name: string;
    body: string;
    code: number;
    originalRequest: Requisicao;
  }[];
  event: { listen: string; script: { exec: string[] } }[];
};

export function inventario() {
  const arquivo = resolve('../postman/Korus.postman_collection.json');
  const colecao = JSON.parse(readFileSync(arquivo, 'utf8')) as Item;
  const itens = colecao
    .item!.filter((grupo) =>
      ['Clientes', 'Orçamentos comerciais', 'Categorias e produtos', 'Vendas'].includes(
        grupo.name,
      ),
    )
    .flatMap((grupo) => grupo.item ?? []);
  const obter = (nome: string) => {
    const encontrados = itens.filter((i) => i.name === nome);
    if (encontrados.length !== 1)
      throw new Error('Operação ambígua ou ausente: ' + nome);
    return encontrados[0];
  };
  return { colecao, obter };
}

export function preencher(texto: string, valores: Record<string, string>) {
  return texto.replace(/{{(\w+)}}/g, (_, nome: string) => {
    if (!Object.hasOwn(valores, nome))
      throw new Error('Variável ausente: ' + nome);
    return valores[nome];
  });
}
