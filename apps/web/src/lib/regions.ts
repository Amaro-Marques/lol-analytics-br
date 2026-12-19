import { parseServerEnv } from "@lol/shared/env";
import { isRegionId, type RegionId } from "@lol/shared/regions";

/**
 * Regiões que o site atende (decisão 031). Servir é ingerir: a lista é `INGEST_REGIONS`, já validada no boot.
 * O resultado fica memoizado pelo valor da variável. Em produção ela não muda; a chave existe
 * para uma leitura nova quando o valor muda no mesmo processo (os testes).
 */
let memoKey: string | undefined;
let memoRegions: readonly RegionId[] | undefined;

export function getServedRegions(): readonly RegionId[] {
  const key = process.env.INGEST_REGIONS ?? "";
  if (memoRegions !== undefined && memoKey === key) return memoRegions;

  const regions = parseServerEnv(process.env).INGEST_REGIONS;
  memoKey = key;
  memoRegions = regions;
  return memoRegions;
}

/** Primeira região de `INGEST_REGIONS`. É o padrão do meta e dos formulários. */
export function getDefaultRegion(): RegionId {
  const region = getServedRegions()[0];
  if (region === undefined) {
    throw new Error("INGEST_REGIONS precisa de ao menos uma região");
  }
  return region;
}

export type RegionAvailability =
  | { readonly status: "served"; readonly region: RegionId }
  | { readonly status: "unsupported"; readonly region: RegionId }
  | { readonly status: "unknown" };

/**
 * Classifica o id que veio na URL. `unknown` não está no registro. `unsupported` está cadastrada,
 * mas não entra em `INGEST_REGIONS` (ou está desligada no código, como o cluster `sea`).
 */
export function resolveServedRegion(value: string): RegionAvailability {
  const normalized = value.toLowerCase();
  if (!isRegionId(normalized)) return { status: "unknown" };
  if (!getServedRegions().includes(normalized)) {
    return { status: "unsupported", region: normalized };
  }
  return { status: "served", region: normalized };
}

/** Id servido, ou null. Perfil e partida ao vivo tratam null como 404. */
export function servedRegionId(value: string): RegionId | null {
  const resolved = resolveServedRegion(value);
  return resolved.status === "served" ? resolved.region : null;
}
