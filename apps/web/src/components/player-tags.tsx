import type { PlayerTag, Tone } from "@/lib/live-insights";
import { TONE_CHIP } from "./status-style";

/** Palavra lida pelo leitor de tela antes da marca: a cor não é o único sinal do status. */
const TONE_WORD: Record<Tone, string> = {
  good: "Ponto forte",
  bad: "Ponto fraco",
  neutral: "Informação",
};

/** Marcas do jogador (partida ao vivo e perfil), com o critério ao passar o mouse. */
export function TagList({
  tags,
  className = "mt-2.5",
}: {
  readonly tags: readonly PlayerTag[];
  readonly className?: string;
}) {
  return (
    <ul aria-label="Marcas do jogador" className={`flex flex-wrap gap-1.5 ${className}`}>
      {tags.map((tag) => (
        <li
          key={tag.id}
          title={tag.detail}
          className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${TONE_CHIP[tag.tone]}`}
        >
          <ToneGlyph tone={tag.tone} />
          <span className="sr-only">{TONE_WORD[tag.tone]}: </span>
          {tag.label}
          <span className="sr-only">. {tag.detail}</span>
        </li>
      ))}
    </ul>
  );
}

/** Seta para cima, para baixo ou ponto: a cor não é o único sinal do status. */
export function ToneGlyph({ tone }: { readonly tone: Tone }) {
  if (tone === "neutral") {
    return <span aria-hidden="true" className="size-1 rounded-full bg-current" />;
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 8 8" className="size-2 fill-current">
      {tone === "good" ? <path d="M4 1 7.5 6.5h-7z" /> : <path d="M4 7 .5 1.5h7z" />}
    </svg>
  );
}

/** Vitórias e derrotas recentes, da mais nova (à esquerda) para a mais antiga. */
export function ResultsStrip({
  results,
  size = "sm",
}: {
  readonly results: readonly boolean[];
  readonly size?: "sm" | "md";
}) {
  const wins = results.filter(Boolean).length;
  const bar = size === "md" ? "h-5 w-2" : "h-3.5 w-1.5";
  return (
    <span className="flex items-center gap-1.5">
      <span className="sr-only">
        {results.length === 1
          ? "1 partida ranqueada"
          : `Últimas ${results.length} ranqueadas, da mais recente`}
        : {results.map((win) => (win ? "vitória" : "derrota")).join(", ")}.
      </span>
      <span aria-hidden="true" className="flex gap-0.5">
        {results.map((win, index) => (
          <span
            // A ordem é fixa (da mais recente), então o índice identifica a partida.
            key={index}
            className={`rounded-sm ${bar} ${win ? "bg-good" : "bg-bad"}`}
          />
        ))}
      </span>
      <span aria-hidden="true">
        {wins}V {results.length - wins}D
      </span>
    </span>
  );
}
