/** Elos ranqueados do League of Legends, do mais baixo ao mais alto. */
export const TIERS = [
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
] as const;

export type Tier = (typeof TIERS)[number];

/** Elos sem divisão (I-IV): apenas Master, Grandmaster e Challenger. */
export const APEX_TIERS = [
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
] as const satisfies readonly Tier[];
