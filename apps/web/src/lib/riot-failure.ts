import { RiotApiError, RiotNetworkError } from "@lol/riot/errors";
import { VisitorLimitError, visitorWaitMinutes } from "./visitor-cap";

/** O que a página mostra quando a Riot não devolve o que foi pedido. */
export interface RiotFailure {
  readonly title: string;
  readonly detail: string;
}

/**
 * Traduz a falha da Riot para quem está na página. 404 fica de fora: a página trata como
 * "não encontrado". O texto diz o que fazer em seguida.
 */
export function riotFailure(error: unknown): RiotFailure {
  if (error instanceof VisitorLimitError) {
    const minutes = visitorWaitMinutes(error.retryAfterMs);
    return {
      title: "Muitas buscas em pouco tempo",
      detail: `Espere cerca de ${minutes} min e tente de novo. Perfis vistos há pouco continuam abrindo.`,
    };
  }
  if (error instanceof RiotApiError && error.status === 429) {
    return {
      title: "Muitas consultas agora",
      detail: "A Riot limitou as consultas por alguns instantes. Espere um minuto e tente de novo.",
    };
  }
  if (error instanceof RiotApiError && (error.status === 401 || error.status === 403)) {
    return {
      title: "Consulta à Riot indisponível",
      detail: "A chave da API não foi aceita. A busca volta quando ela estiver válida.",
    };
  }
  if (error instanceof RiotNetworkError) {
    return {
      title: "A Riot não respondeu",
      detail: "A conexão com a Riot falhou. Tente de novo em alguns minutos.",
    };
  }
  return {
    title: "Busca indisponível",
    detail: "A Riot não respondeu agora. Tente de novo em alguns minutos.",
  };
}
