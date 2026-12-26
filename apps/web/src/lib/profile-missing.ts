import { RiotApiError } from "@lol/riot/errors";
import type { RegionId } from "@lol/shared/regions";
import { readCache, writeCache } from "./redis";
import { PROFILE_MISSING_SECONDS } from "./visitor-limits";

/** Mesma chave para perfil, Atualizar e resolveAccount. Ignora maiúsculas, como a Riot. */
export function profileMissingKey(region: RegionId, gameName: string, tagLine: string): string {
  return `profile-missing:v1:${region}:${gameName.toLowerCase()}#${tagLine.toLowerCase()}`;
}

export function missingAccountError(): RiotApiError {
  return new RiotApiError(404, "profile-missing");
}

/** Leitura positiva vira o mesmo 404 de uma conta que a Riot não achou. */
export async function rejectIfProfileMissing(
  region: RegionId,
  gameName: string,
  tagLine: string,
): Promise<void> {
  const hit = await readCache<true>(profileMissingKey(region, gameName, tagLine));
  if (hit === true) throw missingAccountError();
}

/** Só o 404 da ACCOUNT-V1 grava. Falha de gravação não derruba a página. */
export async function rememberMissingProfile(
  region: RegionId,
  gameName: string,
  tagLine: string,
): Promise<void> {
  try {
    await writeCache(profileMissingKey(region, gameName, tagLine), PROFILE_MISSING_SECONDS, true);
  } catch {
    // Sem Redis a próxima visita consulta a Riot de novo.
  }
}

const ACCOUNT_BY_RIOT_ID = "/riot/account/v1/accounts/by-riot-id/";

/** 404 da ACCOUNT-V1 por Riot ID. Só este grava `profile-missing`. */
export function isAccountByRiotIdNotFound(error: unknown): boolean {
  return (
    error instanceof RiotApiError &&
    error.status === 404 &&
    error.path.startsWith(ACCOUNT_BY_RIOT_ID)
  );
}

const SUMMONER_BY_PUUID = "/lol/summoner/v4/summoners/by-puuid/";

/** A conta Riot existe (a ACCOUNT-V1 respondeu) e a região não tem invocador de LoL para ela. */
export function isSummonerNotFound(error: unknown): boolean {
  return (
    error instanceof RiotApiError &&
    error.status === 404 &&
    error.path.startsWith(SUMMONER_BY_PUUID)
  );
}

/**
 * Conta que a Riot não achou, ou o mesmo 404 lido do cache. Outro 404 (summoner, partida)
 * não entra: a leitura do cache continua valendo.
 */
export function isAccountNotFound(error: unknown): boolean {
  if (!(error instanceof RiotApiError) || error.status !== 404) return false;
  return error.path === "profile-missing" || error.path.startsWith(ACCOUNT_BY_RIOT_ID);
}
