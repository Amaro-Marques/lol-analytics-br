import { describe, expect, it } from "vitest";
import { TIER_FLOOR_TOOLTIP } from "./meta-view";
import {
  ariaSortValue,
  EMPTY_SEARCH_TITLE,
  emptySearchDetail,
  firstSearchParam,
  MAX_QUERY_LENGTH,
  nextSortState,
  parseTierListParams,
  searchResultText,
  sortControlDescription,
  sortDirectionOptions,
  sortStatusText,
  TIER_SORT_OPTIONS,
  TIER_SORTS,
  tierListCaption,
  tierListHrefFromPosicao,
  tierListQuery,
} from "./tier-list-params";

const padrao = { q: "", sort: "piso", dir: "desc" } as const;

describe("parseTierListParams", () => {
  it("cai no padrão quando não há parâmetros", () => {
    expect(parseTierListParams({})).toEqual(padrao);
  });

  it("ignora sort e dir inválidos, e dir sem sort válido", () => {
    expect(parseTierListParams({ sort: "foo", dir: "up" })).toEqual(padrao);
    expect(parseTierListParams({ dir: "asc" })).toEqual(padrao);
    expect(parseTierListParams({ sort: "nao-existe", dir: "desc" })).toEqual(padrao);
  });

  it("ao trocar a coluna no formulário, volta à direção padrão da coluna nova", () => {
    expect(parseTierListParams({ sort: "campeao", dir: "desc", sortAtual: "vitorias" })).toEqual({
      q: "",
      sort: "campeao",
      dir: "asc",
    });
    expect(parseTierListParams({ sort: "jogos", dir: "asc", sortAtual: "piso" })).toEqual({
      q: "",
      sort: "jogos",
      dir: "desc",
    });
  });

  it("mantém dir quando a coluna não muda, e quando o link não manda sortAtual", () => {
    expect(parseTierListParams({ sort: "vitorias", dir: "asc", sortAtual: "vitorias" })).toEqual({
      q: "",
      sort: "vitorias",
      dir: "asc",
    });
    expect(parseTierListParams({ sort: "campeao", dir: "desc" })).toEqual({
      q: "",
      sort: "campeao",
      dir: "desc",
    });
  });

  it("usa a direção padrão da coluna quando dir falta ou é inválido", () => {
    expect(parseTierListParams({ sort: "campeao" })).toEqual({
      q: "",
      sort: "campeao",
      dir: "asc",
    });
    expect(parseTierListParams({ sort: "jogos", dir: "up" })).toEqual({
      q: "",
      sort: "jogos",
      dir: "desc",
    });
    expect(parseTierListParams({ sort: "vitorias", dir: "asc" })).toEqual({
      q: "",
      sort: "vitorias",
      dir: "asc",
    });
  });

  it("usa o primeiro valor quando o parâmetro vem repetido", () => {
    expect(
      parseTierListParams({
        q: ["  Ahri  ", "zed"],
        sort: ["vitorias", "piso"],
        dir: ["asc", "desc"],
      }),
    ).toEqual({ q: "Ahri", sort: "vitorias", dir: "asc" });
    expect(firstSearchParam(["escolha", "jogos"])).toBe("escolha");
    expect(firstSearchParam([])).toBeUndefined();
  });

  it("trata q só com espaços ou só com símbolos como sem busca", () => {
    expect(parseTierListParams({ q: "   " }).q).toBe("");
    expect(parseTierListParams({ q: "'''" }).q).toBe("");
    expect(parseTierListParams({ q: "!!!" }).q).toBe("");
  });

  it("recorta q em 40 caracteres depois do trim e mantém a pontuação do nome", () => {
    expect(parseTierListParams({ q: `  ${"a".repeat(50)}  ` }).q).toBe(
      "a".repeat(MAX_QUERY_LENGTH),
    );
    expect(parseTierListParams({ q: "  kai'sa  " }).q).toBe("kai'sa");
    expect(MAX_QUERY_LENGTH).toBe(40);
  });
});

describe("tierListQuery", () => {
  it("omite q vazio e a ordenação padrão, na ordem lane, q, sort, dir", () => {
    expect(tierListQuery({ lane: "mid" }).toString()).toBe("lane=mid");
    expect(tierListQuery({ lane: "mid", q: "ahri" }).toString()).toBe("lane=mid&q=ahri");
    expect(tierListQuery({ lane: "mid", q: "", sort: "piso", dir: "desc" }).toString()).toBe(
      "lane=mid",
    );
  });

  it("omite a direção quando ela é a padrão da coluna e inclui quando não é", () => {
    expect(tierListQuery({ lane: "mid", sort: "vitorias", dir: "desc" }).toString()).toBe(
      "lane=mid&sort=vitorias",
    );
    expect(tierListQuery({ lane: "mid", sort: "vitorias", dir: "asc" }).toString()).toBe(
      "lane=mid&sort=vitorias&dir=asc",
    );
    expect(tierListQuery({ lane: "jg", sort: "campeao", dir: "asc" }).toString()).toBe(
      "lane=jg&sort=campeao",
    );
    expect(tierListQuery({ lane: "jg", q: "lee", sort: "piso", dir: "asc" }).toString()).toBe(
      "lane=jg&q=lee&sort=piso&dir=asc",
    );
  });
});

describe("nextSortState", () => {
  it("aplica a direção padrão numa coluna inativa e inverte a coluna ativa", () => {
    expect(nextSortState(padrao, "vitorias")).toEqual({ sort: "vitorias", dir: "desc" });
    expect(nextSortState(padrao, "campeao")).toEqual({ sort: "campeao", dir: "asc" });
    expect(nextSortState({ sort: "vitorias", dir: "desc" }, "vitorias")).toEqual({
      sort: "vitorias",
      dir: "asc",
    });
    expect(nextSortState({ sort: "campeao", dir: "asc" }, "campeao")).toEqual({
      sort: "campeao",
      dir: "desc",
    });
  });

  it("omite sort e dir quando o clique volta ao padrão", () => {
    const voltou = nextSortState({ sort: "piso", dir: "asc" }, "piso");

    expect(voltou).toEqual({ sort: "piso", dir: "desc" });
    expect(tierListQuery({ lane: "mid", ...voltou }).toString()).toBe("lane=mid");
    expect(
      tierListQuery({
        lane: "mid",
        ...nextSortState({ sort: "escolha", dir: "asc" }, "piso"),
      }).toString(),
    ).toBe("lane=mid");
  });
});

describe("redirecionamento de posicao", () => {
  it("preserva q, sort e dir e omite a direção padrão da coluna", () => {
    expect(tierListHrefFromPosicao("utility", { q: "nami", sort: "jogos", dir: "desc" })).toBe(
      "/meta?lane=sup&q=nami&sort=jogos",
    );
    expect(tierListHrefFromPosicao("utility", { q: "nami", sort: "jogos", dir: "asc" })).toBe(
      "/meta?lane=sup&q=nami&sort=jogos&dir=asc",
    );
  });

  it("não redireciona sem posicao reconhecida", () => {
    expect(tierListHrefFromPosicao(undefined, padrao)).toBeUndefined();
    expect(tierListHrefFromPosicao("xyz", padrao)).toBeUndefined();
    expect(tierListHrefFromPosicao(["utility"], padrao)).toBeUndefined();
  });
});

describe("textos da busca e da ordenação", () => {
  it("lista as cinco colunas do controle e as direções", () => {
    expect(TIER_SORT_OPTIONS.map((option) => option.value)).toEqual([...TIER_SORTS]);
    expect(TIER_SORT_OPTIONS.map((option) => option.label)).toEqual([
      "Piso",
      "Nome do campeão",
      "Vitórias",
      "Escolha",
      "Jogos",
    ]);
    expect(sortDirectionOptions("vitorias").map((option) => option.label)).toEqual([
      "Maior primeiro",
      "Menor primeiro",
    ]);
    expect(sortDirectionOptions("campeao").map((option) => [option.value, option.label])).toEqual([
      ["asc", "A → Z"],
      ["desc", "Z → A"],
    ]);
  });

  it("descreve a ordenação fora do padrão e o resultado da busca", () => {
    expect(sortStatusText("piso", "desc")).toBeNull();
    expect(sortStatusText("escolha", "desc")).toBe("Ordenado por Escolha, do maior para o menor");
    expect(sortStatusText("jogos", "asc")).toBe("Ordenado por Jogos, do menor para o maior");
    expect(sortStatusText("campeao", "asc")).toBe("Ordenado por nome, de A a Z");
    expect(sortStatusText("campeao", "desc")).toBe("Ordenado por nome, de Z a A");
    expect(searchResultText(1, "ahri", "Meio")).toBe("1 campeão encontrado para “ahri” no Meio");
    expect(searchResultText(2, "kai", "Suporte")).toBe(
      "2 campeões encontrados para “kai” no Suporte",
    );
  });

  it("monta o estado vazio e a legenda da tabela", () => {
    expect(EMPTY_SEARCH_TITLE).toBe("Nenhum campeão encontrado");
    expect(emptySearchDetail("Meio", "xyz")).toBe(
      "Nenhum campeão do Meio corresponde a “xyz” neste patch.",
    );
    expect(tierListCaption("Meio", "piso", "desc", "")).toBe(
      `Tier list de Meio, ordenada pelo piso (${TIER_FLOOR_TOOLTIP})`,
    );
    expect(tierListCaption("Selva", "vitorias", "asc", "")).toBe(
      "Tier list de Selva, ordenada por Vitórias, do menor para o maior",
    );
    expect(tierListCaption("Meio", "piso", "desc", "ahri")).toBe(
      `Tier list de Meio, ordenada pelo piso (${TIER_FLOOR_TOOLTIP}), filtrada por “ahri”`,
    );
  });

  it("traduz a coluna ativa para aria-sort e para o texto só de leitor de tela", () => {
    expect(ariaSortValue("vitorias", "vitorias", "asc")).toBe("ascending");
    expect(ariaSortValue("vitorias", "vitorias", "desc")).toBe("descending");
    expect(ariaSortValue("jogos", "vitorias", "desc")).toBe("none");
    expect(sortControlDescription("vitorias", "vitorias", "desc")).toBe(
      ", ordenado do maior para o menor. Ativar para inverter",
    );
    expect(sortControlDescription("vitorias", "vitorias", "asc")).toBe(
      ", ordenado do menor para o maior. Ativar para inverter",
    );
    expect(sortControlDescription("vitorias", "piso", "desc")).toBe(
      ", ordenar do maior para o menor",
    );
    expect(sortControlDescription("campeao", "campeao", "asc")).toBe(
      ", ordenado de A a Z. Ativar para inverter",
    );
    expect(sortControlDescription("campeao", "campeao", "desc")).toBe(
      ", ordenado de Z a A. Ativar para inverter",
    );
    expect(sortControlDescription("campeao", "piso", "desc")).toBe(", ordenar de A a Z");
  });
});
