"use client";

import Link from "next/link";
import { useEffect } from "react";
import {
  linkClass,
  mainClass,
  pageTitleClass,
  panelClass,
  primaryButtonClass,
  textTargetClass,
} from "@/components/ui";

/**
 * Erro inesperado de uma página (banco fora, por exemplo). O detalhe fica no log: a mensagem da
 * exceção pode trazer endereço de conexão.
 */
export default function AppError({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    console.error("Falha ao renderizar a página", error);
  }, [error]);

  return (
    <main id="conteudo" className={mainClass}>
      <section className={`${panelClass} max-w-2xl p-6`} role="alert">
        <h1 className={pageTitleClass}>A página não carregou</h1>
        <p className="mt-3 text-mist">
          Algo falhou ao buscar os dados. Tente de novo em alguns instantes.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => reset()}
            className={`${primaryButtonClass} h-10 px-4 text-sm`}
          >
            Tentar de novo
          </button>
          <Link href="/" className={`${linkClass} ${textTargetClass}`}>
            Voltar ao início
          </Link>
        </div>
      </section>
    </main>
  );
}
