/** A Riot respondeu com erro HTTP que não será repetido (4xx) ou esgotou as tentativas. */
export class RiotApiError extends Error {
  readonly status: number;
  readonly path: string;
  /** Presente em 429: tempo informado pela Riot antes de nova tentativa. */
  readonly retryAfterMs: number | undefined;

  constructor(status: number, path: string, retryAfterMs?: number) {
    super(`A Riot respondeu ${status} em ${path}.`);
    this.name = "RiotApiError";
    this.status = status;
    this.path = path;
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
  readonly path: string;

  constructor(path: string, cause: unknown) {
    super(`Falha de rede ao chamar ${path}.`, { cause });
    this.name = "RiotNetworkError";
    this.path = path;
  }
}

/** Resposta 2xx cujo corpo não bate com o schema Zod do endpoint. */
export class RiotResponseError extends Error {
  readonly path: string;

  constructor(path: string, details: string) {
    super(`Resposta da Riot fora do formato esperado em ${path}: ${details}`);
    this.name = "RiotResponseError";
    this.path = path;
  }
}
