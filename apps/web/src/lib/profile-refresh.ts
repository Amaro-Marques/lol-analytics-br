/**
 * Atualização do perfil pedida pelo visitante (decisão 036). Primeiro busca, depois troca o cache:
 * se a Riot falhar, os dados que já estavam na tela continuam lá.
 */
import type { RegionId } from "@lol/shared/regions";
import {
  PROFILE_CACHE_SECONDS,
  fetchProfile,
  normalizeRiotId,
  profileCacheKey,
  type Profile,
} from "./profile";
import {
  isAccountByRiotIdNotFound,
  isAccountNotFound,
  rejectIfProfileMissing,
  rememberMissingProfile,
} from "./profile-missing";
import { CacheUnavailableError, claimInterval, readCache, writeCache } from "./redis";
import { getRefreshRiotClient } from "./riot";
import { riotFailure } from "./riot-failure";
import { VisitorLimitError, countVisitor, visitorWaitMinutes } from "./visitor-cap";

/** Intervalo mínimo entre duas atualizações do mesmo jogador, somando todos os visitantes. */
export const PROFILE_REFRESH_SECONDS = 2 * 60;
const REFRESH_MS = PROFILE_REFRESH_SECONDS * 1000;

export type ProfileRefreshOutcome =
  | { readonly status: "updated"; readonly nextAtMs: number }
  /** `newer`: o cache já tem dados de menos de dois minutos, que a tela pode mostrar. */
  | { readonly status: "wait"; readonly newer: boolean; readonly nextAtMs: number }
  | { readonly status: "failed"; readonly error: unknown; readonly nextAtMs: number };

/** O que volta para o navegador: só dados serializáveis e o texto já pronto. */
export interface ProfileRefreshState {
  readonly status: "idle" | "updated" | "wait" | "failed";
  readonly message: string;
  /** A partir de quando dá para atualizar de novo. */
  readonly nextAtMs?: number;
}

/** Lança CacheUnavailableError, antes de chamar a Riot, se o Redis não puder impor o intervalo. */
export async function refreshProfile(
  region: RegionId,
  gameName: string,
  tagLine: string,
): Promise<ProfileRefreshOutcome> {
  const id = normalizeRiotId(gameName, tagLine);
  const key = profileCacheKey(region, gameName, tagLine);

  const current = await readCache<Profile>(key);
  if (current !== undefined && current.fetchedAtMs + REFRESH_MS > Date.now()) {
    return { status: "wait", newer: true, nextAtMs: current.fetchedAtMs + REFRESH_MS };
  }

  try {
    await rejectIfProfileMissing(region, id.gameName, id.tagLine);
    // Depois de "atualizado há pouco" e antes da reserva: a recusa não gasta o intervalo do jogador.
    await countVisitor("refresh");
  } catch (error) {
    if (error instanceof VisitorLimitError || isAccountNotFound(error)) {
      return { status: "failed", error, nextAtMs: Date.now() };
    }
    throw error;
  }

  const claim = await claimInterval(
    `profile-refresh:v1:${region}:${id.gameName}#${id.tagLine}`,
    PROFILE_REFRESH_SECONDS,
  );
  if (!claim.claimed) {
    return { status: "wait", newer: false, nextAtMs: Date.now() + claim.waitMs };
  }

  // A reserva não é devolvida em caso de falha: o intervalo vale para tentativas.
  const reservedUntilMs = Date.now() + REFRESH_MS;
  try {
    const profile = await fetchProfile(region, id.gameName, id.tagLine, {
      riot: getRefreshRiotClient(),
      known: current?.recent,
      strict: true,
    });
    await writeCache(key, PROFILE_CACHE_SECONDS, profile);
    return { status: "updated", nextAtMs: profile.fetchedAtMs + REFRESH_MS };
  } catch (error) {
    if (isAccountByRiotIdNotFound(error)) {
      await rememberMissingProfile(region, id.gameName, id.tagLine);
    }
    return { status: "failed", error, nextAtMs: reservedUntilMs };
  }
}

const timeFormat = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

/** Arredonda para o minuto de cima: na hora mostrada o botão já funciona. */
function nextTimeSentence(nextAtMs: number): string {
  const minute = Math.ceil(nextAtMs / 60_000) * 60_000;
  return `Você poderá atualizar de novo às ${timeFormat.format(minute)}.`;
}

export const REFRESH_UNAVAILABLE: ProfileRefreshState = {
  status: "failed",
  message: "Atualização indisponível agora.",
};

export function refreshState(outcome: ProfileRefreshOutcome): ProfileRefreshState {
  const { status, nextAtMs } = outcome;
  if (status === "updated") return { status, nextAtMs, message: "Dados atualizados." };

  if (status === "wait") {
    const prefix = outcome.newer ? "Este perfil foi atualizado há pouco. " : "";
    return { status, nextAtMs, message: `${prefix}${nextTimeSentence(nextAtMs)}` };
  }

  if (outcome.error instanceof CacheUnavailableError) return { ...REFRESH_UNAVAILABLE, nextAtMs };
  if (outcome.error instanceof VisitorLimitError) {
    const minutes = visitorWaitMinutes(outcome.error.retryAfterMs);
    return {
      status,
      nextAtMs,
      message: `Você atualizou muitos perfis em pouco tempo. Tente de novo em cerca de ${minutes} min.`,
    };
  }
  // Só o título: o detalhe de `riotFailure` sugere um prazo que não é o do botão.
  const { title } = riotFailure(outcome.error);
  return {
    status,
    nextAtMs,
    message: `${title}. Os dados na tela continuam os de antes. ${nextTimeSentence(nextAtMs)}`,
  };
}
