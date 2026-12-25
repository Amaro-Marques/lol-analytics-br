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
