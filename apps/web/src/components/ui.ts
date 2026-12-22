/** Classes Tailwind repetidas entre páginas. Só strings, para servir a componentes de servidor e de cliente. */

export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

/** Largura e margens de todas as páginas, alinhadas com a barra superior. */
export const containerClass = "mx-auto w-full max-w-7xl px-4 sm:px-6";

/** Conteúdo principal sem espaçamento entre blocos, para a página escolher o seu. */
export const mainBaseClass = `${containerClass} flex flex-1 flex-col pt-8 pb-16`;

export const mainClass = `${mainBaseClass} gap-8`;

export const panelClass = "rounded-xl border border-line bg-panel";

export const linkClass = `rounded-sm text-parchment underline decoration-line underline-offset-4 hover:decoration-gold-soft hover:text-gold-soft ${focusRing}`;

export const fieldClass =
  "rounded-md border border-field-line bg-raised text-parchment placeholder:text-mist " +
  `hover:border-mist ${focusRing}`;

export const primaryButtonClass = `rounded-md bg-gold font-semibold text-ink hover:bg-gold-soft ${focusRing}`;

export const secondaryButtonClass =
  "rounded-md border border-field-line bg-raised font-semibold text-parchment hover:border-mist " +
  `disabled:cursor-wait disabled:opacity-60 ${focusRing}`;

export const pageTitleClass =
  "font-display text-3xl font-semibold text-balance text-parchment sm:text-4xl";

export const sectionTitleClass = "font-display text-xl font-semibold text-parchment";
