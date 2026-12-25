/**
 * Tetos por visitante. Só contam consultas que não estão no cache.
 *
 * Uma busca de perfil custa cerca de 24 chamadas à Riot, e a chave atual permite 100 em 2 min.
 * Rever com chave de produção. Várias pessoas podem dividir o mesmo IP (rede de celular), por
 * isso o teto é curto e vence em 2 min. O limiter da H2 continua sendo o único teto global.
 */
export const VISITOR_WINDOW_MS = 2 * 60 * 1000;

export const VISITOR_CAPS = {
  profile: 4,
  refresh: 5,
  live: 6,
} as const;

export type VisitorAction = keyof typeof VISITOR_CAPS;

/** Conta inexistente (404 da ACCOUNT-V1) fica 2 min, para o mesmo nome não gastar outra chamada. */
export const PROFILE_MISSING_SECONDS = 2 * 60;

/** Prazo total da busca de perfil e da conta/partida ativa do ao vivo. */
export const SCREEN_DEADLINE_MS = 8_000;

/** Prazo total dos detalhes dos 10 jogadores da partida ao vivo. */
export const LIVE_BULK_DEADLINE_MS = 30_000;
