"use server";

import { refresh } from "next/cache";
import { RiotApiError } from "@lol/riot/errors";
import { logFailure } from "@/lib/log-failure";
import { parseRiotId } from "@/lib/profile";
import {
  REFRESH_UNAVAILABLE,
  refreshProfile,
  refreshState,
  type ProfileRefreshState,
} from "@/lib/profile-refresh";
import { servedRegionId } from "@/lib/regions";

const INVALID_PROFILE: ProfileRefreshState = {
  status: "failed",
  message: "Não foi possível atualizar este perfil.",
};

/**
 * Atualiza o perfil de um jogador (decisão 036). Qualquer um pode chamar a action com qualquer
 * entrada, então nada do que chega é confiável. Nunca lança: a falha volta como texto.
 */
export async function refreshProfileAction(
  region: unknown,
  gameName: unknown,
  tagLine: unknown,
): Promise<ProfileRefreshState> {
  try {
    if (typeof region !== "string" || typeof gameName !== "string" || typeof tagLine !== "string") {
      return INVALID_PROFILE;
    }
    const served = servedRegionId(region);
    const riotId = parseRiotId(gameName, tagLine);
    if (served === null || riotId === null) return INVALID_PROFILE;

    const outcome = await refreshProfile(served, riotId.gameName, riotId.tagLine);
    if (outcome.status === "failed") logRefreshFailure(served, outcome.error);
    // Só quando há dado novo no cache. Nos outros casos, renderizar de novo com o cache vencido
    // poderia trocar o perfil por uma tela de erro.
    if (outcome.status === "updated" || (outcome.status === "wait" && outcome.newer)) refresh();
    return refreshState(outcome);
  } catch (error) {
    logRefreshFailure(typeof region === "string" ? region.slice(0, 8) : null, error);
    return REFRESH_UNAVAILABLE;
  }
}

function logRefreshFailure(region: string | null, error: unknown): void {
  logFailure("Falha ao atualizar o perfil", region, error, {
    status: error instanceof RiotApiError ? error.status : null,
    error: error instanceof Error ? error.name : typeof error,
  });
}
