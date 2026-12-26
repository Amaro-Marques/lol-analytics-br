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

/**
 * Compara dois patches ("16.9", "16.10") pelas partes numéricas: negativo se `a` é mais antigo que
 * `b`, zero se são iguais. Parte que falta conta como zero.
 */
export function comparePatches(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
