"use client";

import { useLinkStatus } from "next/link";

/**
 * Ponto que pulsa enquanto o link clicado carrega a próxima página. Fica dentro de um `<Link>`;
 * sem JavaScript, o link continua funcionando e o ponto não aparece.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={`size-1.5 shrink-0 rounded-full bg-gold transition-opacity ${
        pending ? "opacity-100 motion-safe:animate-pulse" : "opacity-0"
      }`}
    />
  );
}
