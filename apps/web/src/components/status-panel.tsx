import Link from "next/link";
import type { ReactNode } from "react";
import { linkClass, mainClass, pageTitleClass, panelClass, textTargetClass } from "./ui";

/**
 * Aviso de página inteira: busca que falhou, endereço inexistente ou erro inesperado. O link de
 * volta fica sempre no mesmo lugar.
 */
export function StatusPanel({
  title,
  detail,
  alert = false,
  extra,
}: {
  readonly title: string;
  readonly detail: string;
  /** Liga o aviso para o leitor de tela. 404 não é um erro de formulário, então fica desligado. */
  readonly alert?: boolean;
  readonly extra?: ReactNode;
}) {
  return (
    <main id="conteudo" className={mainClass}>
      <section className={`${panelClass} max-w-2xl p-6`} role={alert ? "alert" : undefined}>
        <h1 className={pageTitleClass}>{title}</h1>
        <p className="mt-3 text-mist">{detail}</p>
        {extra}
        {/* No celular o vão é maior para o alvo não cobrir o do link que vier em `extra`. */}
        <p className="mt-6 sm:mt-5">
          <Link href="/" className={`${linkClass} ${textTargetClass}`}>
            Voltar ao início
          </Link>
        </p>
      </section>
    </main>
  );
}
