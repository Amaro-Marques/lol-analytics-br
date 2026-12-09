/** O que impediu a busca de seguir para o perfil ou para a partida ao vivo. */
export interface SearchFailure {
  readonly title: string;
  readonly detail: string;
  /** Aviso para leitor de tela. Abrir a página sem ter buscado nada não é um erro. */
  readonly alert: boolean;
}

const RIOT_ID_HINT =
  "Informe o Riot ID completo, no formato Nome#TAG. O nome tem de 3 a 16 caracteres, e a tag, de 3 a 5 letras ou números.";

/**
 * Texto da página de busca quando o formulário não pode redirecionar. Região inválida e Riot ID
 * inválido têm avisos diferentes, para o usuário saber o que corrigir.
 */
export function searchFailure(input: {
  readonly regionValid: boolean;
  /** Região cadastrada, mas fora de `INGEST_REGIONS`. Não é o mesmo que um id desconhecido. */
  readonly regionUnsupported?: boolean;
  readonly riotIdValid: boolean;
  readonly riotIdEmpty: boolean;
}): SearchFailure {
  if (input.regionUnsupported) {
    if (!input.riotIdValid) {
      return {
        title: "Busca inválida",
        detail: `Região ainda não disponível. ${RIOT_ID_HINT}`,
        alert: true,
      };
    }
    return {
      title: "Região ainda não disponível",
      detail:
        "Essa região está cadastrada, mas o site ainda não a atende. Escolha uma das regiões do seletor e busque de novo.",
      alert: true,
    };
  }
  if (!input.regionValid && !input.riotIdValid) {
    return {
      title: "Busca inválida",
      detail: `Escolha uma região da lista. ${RIOT_ID_HINT}`,
      alert: true,
    };
  }
  if (!input.regionValid) {
    return {
      title: "Região indisponível",
      detail: "Essa região não está na lista. Escolha uma das regiões do seletor e busque de novo.",
      alert: true,
    };
  }
  if (input.riotIdEmpty) {
    return {
      title: "Buscar invocador",
      detail: RIOT_ID_HINT,
      alert: false,
    };
  }
  return {
    title: "Riot ID inválido",
    detail: RIOT_ID_HINT,
    alert: true,
  };
}
