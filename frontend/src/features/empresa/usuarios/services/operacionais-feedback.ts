import { OperacionalRequestError } from "./operacionais-http";

export function mensagemOperacional(
  error: unknown,
  operation: "list" | "save" | "transfer" | "invite" | "access" | "history",
  router: { replace: (path: string) => void },
): string {
  if (error instanceof OperacionalRequestError) {
    if (error.kind === "unauthenticated") {
      router.replace("/login");
      return "Sua sessão foi encerrada. Entre novamente para continuar.";
    }
    if (error.kind === "forbidden")
      return "Seu perfil ou a filial selecionada não permite esta operação.";
    if (error.kind === "not-found")
      return "O usuário não foi encontrado nesta filial. Volte à lista e atualize os dados.";
    if (error.kind === "conflict")
      if (operation === "access")
        return "A situação do usuário mudou ou há outra operação em andamento. Atualize os dados antes de tentar novamente.";
    if (error.kind === "conflict")
      return operation === "transfer"
        ? "Os dados foram alterados. Atualize os dados e revise o destino antes de confirmar novamente."
        : "Não foi possível salvar. O e-mail pode estar em uso ou os dados foram alterados. Revise e tente novamente.";
    if (error.kind === "invalid")
      return "Revise os campos e filtros informados e tente novamente.";
  }
  if (operation === "access")
    return "Não foi possível confirmar a alteração de acesso. Consulte novamente o usuário antes de tentar outra vez.";
  if (operation === "history")
    return "Não foi possível carregar o histórico. Verifique sua conexão e tente novamente.";
  return operation === "invite"
    ? "Não foi possível confirmar a solicitação do convite. Consulte novamente antes de tentar outra vez."
    : operation === "transfer"
      ? "Não foi possível confirmar a transferência. Atualize os dados antes de tentar novamente."
      : operation === "save"
        ? "Não foi possível confirmar a gravação. Consulte a lista antes de repetir o cadastro. Seus dados foram preservados."
        : "Não foi possível carregar os usuários. Verifique sua conexão e tente novamente.";
}
