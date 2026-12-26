"use client";

import { useActionState, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { refreshProfileAction } from "@/app/invocador/actions";
import type { ProfileRefreshState } from "@/lib/profile-refresh";
import { secondaryButtonClass } from "./ui";

const TICK_MS = 10_000;

function subscribeToClock(onTick: () => void): () => void {
  const timer = setInterval(onTick, TICK_MS);
  return () => clearInterval(timer);
}

/** Arredondado para o instante anterior do relógio, para o valor não mudar a cada leitura. */
function clockNow(): number {
  return Math.floor(Date.now() / TICK_MS) * TICK_MS;
}

function elapsedLabel(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  return minutes < 1 ? "agora há pouco" : `há ${minutes} min`;
}

const IDLE: ProfileRefreshState = { status: "idle", message: "" };

/** A action rejeita sem rede ou depois de um deploy. Sem tratar, o erro trocaria a página toda. */
const UNREACHABLE: ProfileRefreshState = {
  status: "failed",
  message:
    "Não foi possível atualizar. Os dados na tela continuam os de antes. Confira a conexão ou recarregue a página.",
};

interface ProfileRefreshProps {
  readonly region: string;
  readonly gameName: string;
  readonly tagLine: string;
  readonly fetchedAtMs: number;
  /** Hora do servidor ao renderizar. O HTML e a hidratação usam o mesmo valor. */
  readonly renderedAtMs: number;
  /** Outras ações do cabeçalho, ao lado do botão. */
  readonly children?: ReactNode;
}

export function ProfileRefresh({
  region,
  gameName,
  tagLine,
  fetchedAtMs,
  renderedAtMs,
  children,
}: ProfileRefreshProps) {
  const now = useSyncExternalStore(subscribeToClock, clockNow, () => renderedAtMs);
  const [state, formAction, pending] = useActionState(async () => {
    try {
      return await refreshProfileAction(region, gameName, tagLine);
    } catch {
      return UNREACHABLE;
    }
  }, IDLE);

  // O botão desabilitado perde o foco. Quem usa teclado volta para ele quando a busca termina.
  const buttonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (pending || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) buttonRef.current?.focus({ preventScroll: true });
  }, [pending]);

  return (
    <div className="flex w-full flex-col items-start gap-1.5 sm:ml-auto sm:w-auto sm:items-end">
      <div className="flex flex-wrap items-center gap-3">
        <form action={formAction}>
          <button
            ref={buttonRef}
            type="submit"
            onClick={(event) => {
              restoreFocus.current = document.activeElement === event.currentTarget;
            }}
            disabled={pending}
            className={`${secondaryButtonClass} h-11 px-4 text-sm sm:h-10`}
          >
            {pending ? "Atualizando…" : "Atualizar"}
          </button>
        </form>
        {children}
      </div>
      <p className="text-xs text-mist tabular-nums">
        Atualizado{" "}
        <time dateTime={new Date(fetchedAtMs).toISOString()}>
          {elapsedLabel(now - fetchedAtMs)}
        </time>
      </p>
      <p role="status" className="max-w-xs text-sm text-parchment empty:-mt-1.5 sm:text-right">
        {pending ? "" : state.message}
      </p>
    </div>
  );
}
