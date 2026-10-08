import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icons";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatBranchCount,
  formatDatePtBr,
  getRegistrationStatusPresentation,
  type RecentRegistration,
} from "../model/dashboard-data";

export function RecentRegistrationsTable({
  registrations,
}: {
  registrations: readonly RecentRegistration[];
}) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-bold text-ink">Cadastros recentes</h2>
        <p className="mt-1 text-xs text-muted">
          Empresas adicionadas recentemente à demonstração
        </p>
      </div>

      <Table className="min-w-[44rem]">
        <TableCaption className="sr-only">
          Lista ilustrativa de empresas cadastradas recentemente
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Empresa</TableHead>
            <TableHead>Filiais</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Data de cadastro</TableHead>
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {registrations.map((registration) => {
            const status = getRegistrationStatusPresentation(
              registration.status,
            );

            return (
              <TableRow key={registration.id}>
                <TableCell className="font-semibold">
                  {registration.companyName}
                </TableCell>
                <TableCell>{formatBranchCount(registration.branches)}</TableCell>
                <TableCell>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </TableCell>
                <TableCell>{formatDatePtBr(registration.registeredAt)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    aria-label={`Detalhes de ${registration.companyName} indisponíveis nesta etapa`}
                    disabled
                    size="icon"
                    title="Detalhes indisponíveis nesta etapa"
                    variant="ghost"
                  >
                    <Icon name="chevron" className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
