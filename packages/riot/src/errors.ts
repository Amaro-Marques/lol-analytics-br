/**
 * Rota sem nome, tag nem puuid. O `path` inteiro continua no erro, para a regra de 404.
 * Exemplo: `/riot/account/v1/accounts/by-riot-id/Nome/TAG` vira `/riot/account/v1/accounts/by-riot-id/…`.
 */
export function riotRoute(path: string): string {
  return path
    .replace(/\/by-riot-id\/[^/]+\/[^/?#]+/, "/by-riot-id/…")
    .replace(/\/by-puuid\/[^/?#]+/, "/by-puuid/…")
    .replace(/\/by-summoner\/[^/?#]+/, "/by-summoner/…");
}

function hidePath(error: Error, path: string): void {
  Object.defineProperty(error, "path", {
    value: path,
    enumerable: false,
    writable: false,
    configurable: true,
  });
}

/** A Riot respondeu com erro HTTP que não será repetido (4xx) ou esgotou as tentativas. */
export class RiotApiError extends Error {
  readonly status: number;
  declare readonly path: string;
  /** Presente em 429: tempo informado pela Riot antes de nova tentativa. */
  readonly retryAfterMs: number | undefined;

  constructor(status: number, path: string, retryAfterMs?: number) {
    super(`A Riot respondeu ${status} em ${riotRoute(path)}.`);
    this.name = "RiotApiError";
    this.status = status;
    hidePath(this, path);
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * O limiter não concedeu a vaga dentro de `maxWaitMs`, antes de chamar a Riot.
 * Status 429 para a fila tratar como limite (não permanente). `local` distingue da resposta da Riot.
 */
export class RiotBusyError extends RiotApiError {
  readonly local = true as const;

  constructor(path = "") {
    super(429, path);
    this.name = "RiotBusyError";
    this.message = "Muitas consultas agora. Tente de novo em alguns segundos.";
  }
}

/** Falha de rede (sem resposta HTTP) depois de esgotar as tentativas. */
export class RiotNetworkError extends Error {
  declare readonly path: string;

  constructor(path: string, cause: unknown) {
    super(`Falha de rede ao chamar ${riotRoute(path)}.`, { cause });
    this.name = "RiotNetworkError";
    hidePath(this, path);
  }
}

/** Resposta 2xx cujo corpo não bate com o schema Zod do endpoint. */
export class RiotResponseError extends Error {
  declare readonly path: string;

  constructor(path: string, details: string) {
    super(`Resposta da Riot fora do formato esperado em ${riotRoute(path)}: ${details}`);
    this.name = "RiotResponseError";
    hidePath(this, path);
  }
}
