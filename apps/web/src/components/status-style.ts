import type { Tone } from "@/lib/live-insights";

/** Cores por status: verde é bom, vermelho é ruim, azul-acinzentado é informação neutra. */
export const TONE_CHIP: Record<Tone, string> = {
  good: "border-good/35 bg-good/10 text-good",
  bad: "border-bad/35 bg-bad/10 text-bad",
  neutral: "border-neutral/30 bg-neutral/10 text-neutral",
};

export const TONE_TEXT: Record<Tone, string> = {
  good: "text-good",
  bad: "text-bad",
  neutral: "text-parchment",
};

export const TONE_FILL: Record<Tone, string> = {
  good: "bg-good",
  bad: "bg-bad",
  neutral: "bg-mist",
};

/** Cor de cada elo, a mesma do emblema no cliente, ajustada para contraste no fundo escuro. */
export const TIER_TEXT: Readonly<Record<string, string>> = {
  IRON: "text-tier-iron",
  BRONZE: "text-tier-bronze",
  SILVER: "text-tier-silver",
  GOLD: "text-tier-gold",
  PLATINUM: "text-tier-platinum",
  EMERALD: "text-tier-emerald",
  DIAMOND: "text-tier-diamond",
  MASTER: "text-tier-master",
  GRANDMASTER: "text-tier-grandmaster",
  CHALLENGER: "text-tier-challenger",
};

export const TIER_FILL: Readonly<Record<string, string>> = {
  IRON: "bg-tier-iron",
  BRONZE: "bg-tier-bronze",
  SILVER: "bg-tier-silver",
  GOLD: "bg-tier-gold",
  PLATINUM: "bg-tier-platinum",
  EMERALD: "bg-tier-emerald",
  DIAMOND: "bg-tier-diamond",
  MASTER: "bg-tier-master",
  GRANDMASTER: "bg-tier-grandmaster",
  CHALLENGER: "bg-tier-challenger",
};

/** Selo do elo no perfil: borda e fundo na cor do elo. */
export const TIER_BADGE: Readonly<Record<string, string>> = {
  IRON: "border-tier-iron/40 bg-tier-iron/10 text-tier-iron",
  BRONZE: "border-tier-bronze/40 bg-tier-bronze/10 text-tier-bronze",
  SILVER: "border-tier-silver/40 bg-tier-silver/10 text-tier-silver",
  GOLD: "border-tier-gold/40 bg-tier-gold/10 text-tier-gold",
  PLATINUM: "border-tier-platinum/40 bg-tier-platinum/10 text-tier-platinum",
  EMERALD: "border-tier-emerald/40 bg-tier-emerald/10 text-tier-emerald",
  DIAMOND: "border-tier-diamond/40 bg-tier-diamond/10 text-tier-diamond",
  MASTER: "border-tier-master/40 bg-tier-master/10 text-tier-master",
  GRANDMASTER: "border-tier-grandmaster/40 bg-tier-grandmaster/10 text-tier-grandmaster",
  CHALLENGER: "border-tier-challenger/40 bg-tier-challenger/10 text-tier-challenger",
};

/** Time azul (100) à esquerda e vermelho (200) à direita, como no jogo. */
export const TEAM_STYLE: Readonly<
  Record<number, { readonly label: string; readonly bar: string; readonly text: string }>
> = {
  100: { label: "Time azul", bar: "bg-team-blue", text: "text-team-blue" },
  200: { label: "Time vermelho", bar: "bg-team-red", text: "text-team-red" },
};
