/*
 * Sem dependências: o proxy de /busca usa este módulo (decisão 044).
 */

/** Liga a página. Vem de variável de ambiente, desligada por padrão. */
export function isLiveGameEnabled(): boolean {
  return process.env.LIVE_GAME_ENABLED === "true";
}
