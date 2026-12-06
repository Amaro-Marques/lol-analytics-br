"use client";

import { useEffect, useState } from "react";

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Tempo de partida, atualizado a cada segundo. O servidor renderiza o valor da hora da consulta e
 * o navegador assume a contagem; a diferença de um segundo entre os dois não é erro.
 */
export function GameClock({ startMs }: { readonly startMs: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // A Riot manda início zero enquanto os jogadores estão na tela de carregamento.
  if (startMs <= 0) return <span>na tela de carregamento</span>;

  return (
    <time
      suppressHydrationWarning
      dateTime={`PT${Math.max(0, Math.floor((now - startMs) / 1000))}S`}
      className="tabular-nums"
    >
      {formatElapsed(now - startMs)}
    </time>
  );
}
