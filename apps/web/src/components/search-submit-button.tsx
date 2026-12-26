"use client";

import { useFormStatus } from "react-dom";

/**
 * Botão de envio da busca. Enquanto a navegação está em curso, avisa que está buscando e recusa um
 * segundo envio. Usa `aria-disabled` em vez de `disabled` para o foco do teclado não sumir.
 */
export function SearchSubmitButton({
  label,
  className,
}: {
  readonly label: string;
  readonly className: string;
}) {
  const { pending } = useFormStatus();

  return (
    <>
      {/* Quem envia com Enter continua com o foco no campo: o aviso é lido por aqui. */}
      <span role="status" className="sr-only">
        {pending ? "Buscando…" : ""}
      </span>
      <button
        type="submit"
        aria-busy={pending}
        aria-disabled={pending}
        // Enter no campo também passa por aqui: o envio implícito é um clique neste botão.
        onClick={pending ? (event) => event.preventDefault() : undefined}
        className={`${className} aria-disabled:cursor-wait aria-disabled:opacity-70`}
      >
        {pending ? "Buscando…" : label}
      </button>
    </>
  );
}
