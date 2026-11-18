"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { CheckCircle2, CircleUserRound, KeyRound, Mail, ShieldCheck } from "lucide-react";

type Conta = { nome: string; email: string; pendente: boolean };
const base = "/api/auth/minha-conta";
const mensagens: Record<number, string> = {
  400: "Confira os dados informados. Se os códigos expiraram, solicite uma nova troca.",
  403: "Não foi possível confirmar sua identidade. Confira a senha atual.",
  409: "Não foi possível concluir a alteração com esses dados. Consulte sua conta novamente.",
  429: "Limite de tentativas atingido. Aguarde um minuto antes de tentar novamente.",
};
export function MinhaContaScreen() {
  const router = useRouter();
  const notify = useToast();
  const [conta, setConta] = useState<Conta | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [verificarResultado, setVerificarResultado] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    fetch(base, { cache: "no-store", signal: abort.signal })
      .then(async (r) => {
        if (r.status === 401) {
          setConta(null);
          router.replace("/login");
          return;
        }
        if (!r.ok) throw new Error();
        const dados: Conta = await r.json();
        if (!abort.signal.aborted) {
          setConta(dados);
          setVerificarResultado(false);
          if (retry > 0) router.refresh();
        }
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setErro("Não foi possível carregar sua conta.");
      });
    return () => abort.abort();
  }, [retry, router]);
  async function salvar(event: FormEvent<HTMLFormElement>, acao: string) {
    event.preventDefault();
    if (lock.current || !conta || verificarResultado) return;
    const form = event.currentTarget;
    const dados = Object.fromEntries(new FormData(form));
    setErro("");
    setAviso("");
    if (acao === "senha" && dados.novaSenha !== dados.repeticao) {
      setErro("A confirmação deve ser igual à nova senha.");
      return;
    }
    delete dados.repeticao;
    lock.current = true;
    setBusy(true);
    try {
      const r = await fetch(base + "/" + acao, {
        method: acao === "nome" ? "PATCH" : "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dados),
        signal: AbortSignal.timeout(20000),
      });
      if (r.status === 401 || r.status === 204) {
        notify(
          r.status === 401
            ? { type: "warning", title: "Sua sessão expirou. Entre novamente." }
            : {
                type: "success",
                title:
                  acao === "senha" ? "Senha alterada." : "E-mail alterado.",
                message: "Entre novamente com os dados atualizados.",
              },
        );
        setConta(null);
        router.replace("/login");
        router.refresh();
        return;
      }
      if (!r.ok) {
        if (r.status >= 500 || r.status === 409) setVerificarResultado(true);
        setErro(
          mensagens[r.status] ??
            "Não foi possível confirmar o resultado. Consulte sua conta antes de tentar novamente.",
        );
        return;
      }
      if (acao === "nome") {
        const { nome } = await r.json();
        setConta({ ...conta, nome });
        router.refresh();
        setAviso("Nome atualizado com sucesso.");
      } else {
        form.reset();
        setConta({ ...conta, pendente: true });
        setAviso(
          "Solicitação registrada. Aguarde os códigos nos dois endereços de e-mail.",
        );
      }
    } catch {
      setVerificarResultado(true);
      setErro(
        "Não foi possível confirmar o resultado. Consulte sua conta antes de tentar novamente.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!conta)
    return (
      <section className="mx-auto w-full max-w-5xl py-4 sm:py-8">
        <Card className="overflow-hidden border-line/80 shadow-sm">
          {erro ? (
            <ErrorState
              title="Minha conta indisponível"
              description={erro}
              onRetry={() => {
                setErro("");
                setRetry((v) => v + 1);
              }}
            />
          ) : (
            <LoadingState message="Carregando sua conta" />
          )}
        </Card>
      </section>
    );
  const partesNome = conta.nome.trim().split(/\s+/);
  const iniciais = [partesNome[0], ...(partesNome.length > 1 ? [partesNome.at(-1)] : [])]
    .map((parte) => Array.from(parte ?? "")[0])
    .join("")
    .toLocaleUpperCase("pt-BR") || "?";
  return (
    <section className="mx-auto w-full max-w-5xl space-y-6 py-1 sm:space-y-8 sm:py-3">
      <header className="relative overflow-hidden rounded-card border border-line bg-surface p-5 shadow-card sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-20 size-64 rounded-full bg-primary-soft/35 blur-3xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted">Preferências da conta</p>
            <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Minha conta</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted">Gerencie seus dados pessoais e a segurança do seu acesso.</p>
          </div>
          <div className="flex min-w-0 items-center gap-3 rounded-control border border-line bg-surface/90 p-3 shadow-sm sm:max-w-[18rem] sm:pr-5">
            <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-bold text-ink ring-2 ring-surface">{iniciais}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{conta.nome}</p>
              <p className="truncate text-xs text-muted" title={conta.email}>{conta.email}</p>
            </div>
          </div>
        </div>
      </header>
      {(erro || aviso || verificarResultado) && (
        <div className="space-y-3">
          {erro && <div role="alert" className="flex items-start gap-3 rounded-control border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger"><span aria-hidden="true" className="mt-0.5 font-bold">!</span><p>{erro}</p></div>}
          {aviso && <div role="status" className="flex items-start gap-3 rounded-control border border-success/20 bg-success-soft px-4 py-3 text-sm text-success"><CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><p>{aviso}</p></div>}
          {verificarResultado && (
            <Button variant="secondary" onClick={() => { setErro(""); setRetry((v) => v + 1); }}>
              Consultar situação da conta
            </Button>
          )}
        </div>
      )}
      <fieldset
        disabled={busy || verificarResultado}
        className="min-w-0 space-y-5 sm:space-y-6"
      >
        <Card className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-10">
          <div>
            <span aria-hidden="true" className="mb-4 grid size-10 place-items-center rounded-control bg-primary-soft text-primary-strong"><CircleUserRound className="size-5" /></span>
            <h2 className="text-lg font-semibold text-ink">Dados pessoais</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Atualize o nome exibido no Korus.</p>
          </div>
          <form onSubmit={(e) => salvar(e, "nome")} className="min-w-0 space-y-5">
            <label className="grid gap-2 text-sm font-medium text-ink">
              Nome
              <Input
                key={conta.nome}
                name="nome"
                autoComplete="name"
                defaultValue={conta.nome}
                required
                maxLength={200}
              />
            </label>
            <div className="flex justify-end border-t border-line pt-5"><Button type="submit">Salvar nome</Button></div>
          </form>
        </Card>
        <Card className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-10">
          <div>
            <span aria-hidden="true" className="mb-4 grid size-10 place-items-center rounded-control bg-primary-soft text-primary-strong"><Mail className="size-5" /></span>
            <h2 className="text-lg font-semibold text-ink">Alteração de e-mail</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Confirme a troca com os códigos enviados aos dois endereços.</p>
            {conta.pendente && <p className="mt-4 inline-flex rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning">Aguardando confirmação</p>}
          </div>
          <div className="min-w-0 space-y-6">
            <div className="rounded-control border border-line bg-subtle/60 px-4 py-3">
              <p className="text-xs font-medium text-muted">E-mail atual</p>
              <p className="mt-1 break-all text-sm font-medium text-ink">{conta.email}</p>
            </div>
          <form
            onSubmit={(e) => salvar(e, "trocas-email")}
            className="space-y-5"
          >
            <h3 className="text-sm font-semibold text-ink">Alterar e-mail</h3>
            <label className="grid gap-2 text-sm font-medium text-ink">
              Novo e-mail
              <Input name="novoEmail" type="email" required maxLength={254} />
            </label>
            <label className="grid gap-2 text-sm font-medium text-ink">
              Senha atual para alterar e-mail
              <Input
                name="senhaAtual"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <div className="flex justify-end border-t border-line pt-5"><Button type="submit" variant="secondary">
              {conta.pendente
                ? "Solicitar novos códigos"
                : "Solicitar alteração de e-mail"}
            </Button></div>
          </form>
          {conta.pendente && (
            <form
              onSubmit={(e) => salvar(e, "trocas-email/confirmar")}
              className="space-y-5 border-t border-line pt-6"
            >
              <p className="rounded-control border border-primary/20 bg-primary-soft/40 px-4 py-3 text-sm leading-6 text-ink">
                Informe os dois códigos em até 30 minutos. Após confirmar, entre
                com o novo e-mail.
              </p>
              <label className="grid gap-2 text-sm font-medium text-ink">
                Código do e-mail atual
                <Input name="confirmacaoAtual" required autoComplete="off" />
              </label>
              <label className="grid gap-2 text-sm font-medium text-ink">
                Código do novo e-mail
                <Input name="confirmacaoNova" required autoComplete="off" />
              </label>
              <div className="flex justify-end border-t border-line pt-5"><Button type="submit">Confirmar troca de e-mail</Button></div>
            </form>
          )}
          </div>
        </Card>
        <Card className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-10">
          <div>
            <span aria-hidden="true" className="mb-4 grid size-10 place-items-center rounded-control bg-primary-soft text-primary-strong"><ShieldCheck className="size-5" /></span>
            <h2 className="text-lg font-semibold text-ink">Segurança</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Mantenha sua senha atualizada para proteger o acesso.</p>
          </div>
          <form onSubmit={(e) => salvar(e, "senha")} className="min-w-0 space-y-5">
            <p className="flex items-start gap-2 rounded-control border border-line bg-subtle/60 px-4 py-3 text-sm leading-6 text-muted">
              <KeyRound aria-hidden="true" className="mt-1 size-4 shrink-0" />
              Use de 8 a 36 caracteres com letra e número. Após salvar, entre
              novamente.
            </p>
            <label className="grid gap-2 text-sm font-medium text-ink">
              Senha atual
              <Input
                name="senhaAtual"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <label className="grid gap-2 text-sm font-medium text-ink">
              Nova senha
              <Input
                name="novaSenha"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={36}
                required
              />
            </label>
            <label className="grid gap-2 text-sm font-medium text-ink">
              Confirmar nova senha
              <Input
                name="repeticao"
                type="password"
                autoComplete="new-password"
                required
              />
            </label>
            <div className="flex justify-end border-t border-line pt-5"><Button type="submit">Alterar senha</Button></div>
          </form>
        </Card>
      </fieldset>
    </section>
  );
}
