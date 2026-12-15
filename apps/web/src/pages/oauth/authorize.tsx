import { useRouter } from "next/router";
import { useEffect, useState } from "react";

import Button from "~/components/Button";
import LoadingSpinner from "~/components/LoadingSpinner";
import { PageHead } from "~/components/PageHead";
import PatternedBackground from "~/components/PatternedBackground";

// Consent screen of the MCP login: claude.ai sends the user here to approve
// access. Texts are Portuguese only, like the rest of this deployment's users.

interface AuthorizeInfo {
  user: { name: string; email: string } | null;
  app: string;
  days: number[];
  defaultDays: number;
}

const OAUTH_PARAMS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "code_challenge",
  "code_challenge_method",
  "state",
  "resource",
] as const;

export default function OAuthAuthorizePage() {
  const router = useRouter();
  const [info, setInfo] = useState<AuthorizeInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [sending, setSending] = useState<"allow" | "deny" | null>(null);

  const params: Record<string, string> = {};
  for (const key of OAUTH_PARAMS) {
    const value = router.query[key];
    if (typeof value === "string") params[key] = value;
  }

  useEffect(() => {
    if (!router.isReady) return;
    const query = new URLSearchParams(params).toString();
    fetch(`/api/oauth/authorize?${query}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = (await res.json()) as AuthorizeInfo & { error?: string };
        if (!res.ok) throw new Error(body.error ?? "Pedido inválido.");
        if (!body.user) {
          void router.replace(
            `/login?next=${encodeURIComponent(router.asPath)}`,
          );
          return;
        }
        setInfo(body);
        setDays(body.defaultDays);
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "Pedido inválido."),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  const answer = async (approve: boolean) => {
    setSending(approve ? "allow" : "deny");
    setError(null);
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-kan-oauth": "1" },
        body: JSON.stringify({ ...params, approve, days }),
      });
      const body = (await res.json()) as { redirect?: string; error?: string };
      if (!res.ok || !body.redirect)
        throw new Error(body.error ?? "Não foi possível concluir.");
      window.location.assign(body.redirect);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível concluir.");
      setSending(null);
    }
  };

  return (
    <>
      <PageHead title="Conectar ao Claude" />
      <div className="relative flex min-h-screen items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <PatternedBackground />
        <div className="z-10 w-full max-w-[420px] space-y-6">
          {!info && !error && (
            <div className="flex justify-center">
              <LoadingSpinner size="lg" />
            </div>
          )}

          {error && !info && (
            <div className="text-center">
              <h2 className="text-2xl font-bold text-light-1000 dark:text-dark-1000">
                Não foi possível conectar
              </h2>
              <p className="mt-4 text-sm text-red-500">{error}</p>
              <p className="mt-2 text-sm text-light-900 dark:text-dark-800">
                Volte ao Claude e tente conectar de novo.
              </p>
            </div>
          )}

          {info && (
            <>
              <div className="text-center">
                <h2 className="text-2xl font-bold text-light-1000 dark:text-dark-1000">
                  Conectar o Claude ao Kanban
                </h2>
                <p className="mt-4 text-sm text-light-900 dark:text-dark-800">
                  O Claude ({info.app}) vai poder ler, criar, alterar e apagar
                  workspaces, quadros e cards em seu nome, com as mesmas
                  permissões que você tem.
                </p>
                <p className="mt-2 text-sm text-light-900 dark:text-dark-800">
                  Conta: <strong>{info.user?.name}</strong> ({info.user?.email})
                </p>
              </div>

              <label className="block text-sm text-light-1000 dark:text-dark-1000">
                Acesso vale por
                <select
                  className="mt-1 block w-full rounded-md border border-light-600 bg-light-50 px-3 py-2 text-sm dark:border-dark-600 dark:bg-dark-300"
                  value={days ?? info.defaultDays}
                  onChange={(e) => setDays(Number(e.target.value))}
                >
                  {info.days.map((d) => (
                    <option key={d} value={d}>
                      {d} dias
                    </option>
                  ))}
                </select>
              </label>

              <p className="text-xs text-light-900 dark:text-dark-800">
                Isso cria a chave de API “Claude (conector)”. Para tirar o
                acesso, apague essa chave em Configurações → API.
              </p>

              {error && <p className="text-sm text-red-500">{error}</p>}

              <div className="flex gap-3">
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={sending !== null}
                  isLoading={sending === "deny"}
                  onClick={() => void answer(false)}
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  fullWidth
                  disabled={sending !== null}
                  isLoading={sending === "allow"}
                  onClick={() => void answer(true)}
                >
                  Permitir
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
