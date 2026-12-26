/** O worker não roda na Vercel e não usa o modo E2E. */
export function refuseWorkerE2e(
  source: Readonly<Record<string, string | undefined>> = process.env,
): void {
  if (source.E2E?.trim() === "1") {
    throw new Error("E2E não vale no worker");
  }
}
