/**
 * Posições (lanes) usadas nas partidas. Os valores batem com `teamPosition`
 * do MATCH-V5, sem a string vazia que a Riot usa quando a posição é desconhecida.
 */
export const ROLES = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;

export type Role = (typeof ROLES)[number];
