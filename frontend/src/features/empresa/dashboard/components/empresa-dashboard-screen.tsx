import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  rotuloDoPerfil,
  type ContextoEmpresa,
} from "@/features/empresa/shell/model/empresa-context";

const modulosFuturos = [
  "Filiais",
  "Usuários",
  "Estoque",
  "Vendas",
  "Ordem de Serviço",
] as const;

export function EmpresaDashboardScreen({
  contexto,
}: {
  contexto: ContextoEmpresa;
}) {
  return (
    <section aria-labelledby="empresa-dashboard-title" className="max-w-3xl">
      <div className="mb-6 space-y-1">
        <h1
          className="text-2xl font-bold tracking-tight text-ink sm:text-3xl"
          id="empresa-dashboard-title"
        >
          Ambiente da empresa
        </h1>
        <p className="text-sm text-muted sm:text-base">
          Bem-vindo ao Korus. Confira o contexto do seu acesso e os módulos
          previstos para as próximas entregas.
        </p>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="text-base font-semibold text-ink">Seu acesso</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted">Identificador da empresa</dt>
            <dd className="mt-1 break-all font-medium text-ink">
              {contexto.empresaNomeFantasia ?? "Nome fantasia indisponível"}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Perfil</dt>
            <dd className="mt-1 font-medium text-ink">
              {rotuloDoPerfil(contexto.perfil)}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Contexto de filial</dt>
            <dd className="mt-1 font-medium text-ink">
              {contexto.perfil === "ADMINISTRADOR"
                ? contexto.filial.status === "selecionada"
                  ? ""
                  : "Todas as filiais"
                : "Filial vinculada"}
              {contexto.filial.status === "selecionada" && (
                <span className="mt-1 block break-all">
                  {contexto.filial.nome ?? "Nome da filial indisponível"}
                </span>
              )}
            </dd>
          </div>
        </dl>
        <p className="mt-5 border-t border-line pt-4 text-sm leading-6 text-muted">
          {contexto.perfil === "ADMINISTRADOR"
            ? "Use o seletor no cabeçalho para trabalhar em uma filial ativa ou consultar o contexto consolidado."
            : "Seu acesso permanece restrito à filial vinculada exibida no cabeçalho."}
        </p>
      </Card>

      <section aria-labelledby="empresa-modulos-title" className="mt-6">
        <h2
          id="empresa-modulos-title"
          className="text-lg font-semibold text-ink"
        >
          Próximos módulos
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          Os módulos abaixo ainda não estão disponíveis para uso.
        </p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {modulosFuturos.map((modulo) => (
            <li key={modulo}>
              <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
                <span className="text-sm font-medium text-ink">{modulo}</span>
                <Badge>Indisponível</Badge>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
