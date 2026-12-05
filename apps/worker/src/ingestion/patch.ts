/**
 * Patch do jogo a partir da versão da partida: "16.23.841.8428" vira "16.23".
 * Retorna `null` se a versão não tiver major e minor numéricos.
 */
export function patchFromGameVersion(gameVersion: string): string | null {
  const [major, minor] = gameVersion.split(".");
  if (major === undefined || minor === undefined) return null;
  if (!/^\d+$/.test(major) || !/^\d+$/.test(minor)) return null;
  return `${major}.${minor}`;
}
