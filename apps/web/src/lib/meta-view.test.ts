import { describe, expect, it } from "vitest";
import {
  type BuildOptionRow,
  type ChampionBuild,
  championBuildsFrom,
  formatWilson,
  groupByRole,
  metaWinRateTone,
  parseBuildSort,
  rankRows,
  runePageFrom,
  sampleLabel,
  selectedBuild,
  selectedRole,
  shardRowOptions,
  sortBuilds,
  type StatRow,
  tierRows,
} from "./meta-view";

function row(overrides: Partial<StatRow>): StatRow {
  return {
    role: "TOP",
    championId: 1,
    games: 100,
    wins: 50,
    winRate: 0.5,
    pickRate: 0.1,
    wilsonLower: null,
    ...overrides,
  };
}

describe("rankRows", () => {
  it("coloca primeiro os limites de Wilson, do maior para o menor", () => {
    const ranked = rankRows([
      row({ championId: 1, wilsonLower: 0.48 }),
      row({ championId: 2, wilsonLower: 0.52 }),
      row({ championId: 3, games: 90 }),
    ]);

    expect(ranked.map((item) => item.championId)).toEqual([2, 1, 3]);
  });

  it("ordena a amostra abaixo do mínimo pelo número de jogos", () => {
    const ranked = rankRows([row({ championId: 1, games: 10 }), row({ championId: 2, games: 40 })]);

    expect(ranked.map((item) => item.championId)).toEqual([2, 1]);
  });

  it("não altera a lista original", () => {
    const input = [row({ championId: 1, games: 10 }), row({ championId: 2, games: 40 })];

    rankRows(input);

    expect(input.map((item) => item.championId)).toEqual([1, 2]);
  });
});

describe("groupByRole", () => {
  it("agrupa na ordem das posições e descarta as posições vazias", () => {
    const groups = groupByRole([
      row({ role: "UTILITY", championId: 3 }),
      row({ role: "TOP", championId: 1 }),
      row({ role: "TOP", championId: 2, games: 200 }),
    ]);

    expect(groups.map((group) => group.role)).toEqual(["TOP", "UTILITY"]);
    expect(groups[0]?.rows.map((item) => item.championId)).toEqual([2, 1]);
  });
});

describe("formatação", () => {
  it("mostra traço quando não há limite de Wilson", () => {
    expect(formatWilson(null)).toBe("—");
  });

  it("formata a fração como percentual com uma casa decimal", () => {
    expect(formatWilson(0.5234)).toContain("52,3");
  });

  it("rotula a amostra pela presença do limite de Wilson", () => {
    expect(sampleLabel(row({ wilsonLower: 0.5 }))).toBe("Suficiente");
    expect(sampleLabel(row({ wilsonLower: null }))).toBe("Abaixo do mínimo");
  });
});

describe("tierRows", () => {
  it("dá tier pela posição no ranking de Wilson e deixa a amostra pequena sem tier", () => {
    // Dez campeões com amostra: o 1º é S, do 2º ao 3º A, do 4º ao 6º B, do 7º ao 9º C e o 10º D.
    const sufficient = Array.from({ length: 10 }, (_, index) =>
      row({ championId: index + 1, wilsonLower: 0.6 - index * 0.01 }),
    );
    const tiered = tierRows([...sufficient, row({ championId: 99, games: 30 })]);

    expect(tiered.map((item) => item.tier)).toEqual([
      "S",
      "A",
      "A",
      "B",
      "B",
      "B",
      "C",
      "C",
      "C",
      "D",
      null,
    ]);
    expect(tiered[0]?.rank).toBe(1);
    expect(tiered.at(-1)).toMatchObject({ championId: 99, rank: null, tier: null });
  });

  it("com um só campeão com amostra, ele é S", () => {
    expect(tierRows([row({ wilsonLower: 0.5 })])[0]?.tier).toBe("S");
  });
});

describe("metaWinRateTone", () => {
  it("pinta de verde a partir de 52% e de vermelho abaixo de 48%", () => {
    expect(metaWinRateTone(0.52, 100)).toBe("good");
    expect(metaWinRateTone(0.5, 100)).toBe("neutral");
    expect(metaWinRateTone(0.479, 100)).toBe("bad");
  });

  it("fica neutro com poucos jogos", () => {
    expect(metaWinRateTone(0.7, 19)).toBe("neutral");
  });
});

describe("selectedRole", () => {
  it("usa a posição pedida quando ela tem dados, sem diferenciar maiúsculas", () => {
    expect(selectedRole("middle", ["TOP", "MIDDLE"])).toBe("MIDDLE");
  });

  it("cai na primeira posição disponível", () => {
    expect(selectedRole("JUNGLE", ["TOP", "MIDDLE"])).toBe("TOP");
    expect(selectedRole(undefined, ["MIDDLE"])).toBe("MIDDLE");
  });
});

describe("runePageFrom", () => {
  it("separa árvores, runas e fragmentos", () => {
    expect(
      runePageFrom([8000, 8010, 9111, 9104, 8299, 8400, 8444, 8451, 5008, 5008, 5001]),
    ).toEqual({
      primaryStyle: 8000,
      primary: [8010, 9111, 9104, 8299],
      secondaryStyle: 8400,
      secondary: [8444, 8451],
      shards: [5008, 5008, 5001],
    });
  });

  it("recusa um formato diferente", () => {
    expect(runePageFrom([8010])).toBeNull();
  });
});

describe("championBuildsFrom", () => {
  const CONQUEROR = [8010, 3078, 6333];
  const GRASP = [8437, 3068, 3075];
  const option = (
    build: number[],
    kind: string,
    ids: number[],
    games: number,
    wins: number,
  ): BuildOptionRow => ({ role: "TOP", build, kind, ids, games, wins });
  const page = [8000, 8010, 9111, 9104, 8299, 8400, 8444, 8451, 5008, 5008, 5001];

  it("agrupa as opções de cada build e calcula a escolha sobre os jogos dela", () => {
    const [build] = championBuildsFrom(
      [
        option(CONQUEROR, "build", CONQUEROR, 40, 22),
        option(CONQUEROR, "boots", [3111], 10, 4),
        option(CONQUEROR, "boots", [3047], 30, 18),
        option(CONQUEROR, "rune_page", page, 20, 11),
        option(CONQUEROR, "item", [3053], 16, 10),
      ],
      200,
    );

    expect(build).toMatchObject({
      key: "8010-3078-6333",
      keystone: 8010,
      items: [3078, 6333],
      games: 40,
      pickRate: 0.2,
      winRate: 0.55,
    });
    expect(build?.boots.map((choice) => choice.value)).toEqual([3047, 3111]);
    expect(build?.boots[0]).toMatchObject({ pickRate: 0.75, winRate: 0.6 });
    expect(build?.runePages[0]?.value.primary[0]).toBe(8010);
    expect(build?.otherItems[0]).toMatchObject({ value: 3053, pickRate: 0.4 });
  });

  it("ordena das mais jogadas e ignora opções sem a linha da build", () => {
    const builds = championBuildsFrom(
      [
        option(GRASP, "build", GRASP, 15, 10),
        option(CONQUEROR, "build", CONQUEROR, 40, 20),
        option([8005, 3031, 3036], "item", [3072], 9, 5),
        option(CONQUEROR, "rune_page", [1, 2, 3], 10, 5),
      ],
      100,
    );

    expect(builds.map((build) => build.key)).toEqual(["8010-3078-6333", "8437-3068-3075"]);
    expect(builds[0]?.runePages).toEqual([]);
  });
});

describe("sortBuilds e selectedBuild", () => {
  const build = (key: string, games: number, wins: number) =>
    championBuildsFrom(
      [
        {
          role: "TOP",
          build: key.split("-").map(Number),
          kind: "build",
          ids: key.split("-").map(Number),
          games,
          wins,
        },
      ],
      1000,
    )[0] as ChampionBuild;
  // A mais jogada perde mais do que ganha; a forte tem 60% em 150 jogos; a sortuda, 3 de 3.
  const popular = build("8010-3078-6333", 300, 140);
  const strong = build("8230-3078-6631", 150, 90);
  const lucky = build("8437-3068-3075", 3, 3);

  it("mais fortes ordena pelo limite de Wilson, com amostra pequena no fim", () => {
    expect(sortBuilds([lucky, popular, strong], "forte").map((item) => item.key)).toEqual([
      strong.key,
      popular.key,
      lucky.key,
    ]);
  });

  it("mais jogadas ordena por jogos", () => {
    expect(sortBuilds([lucky, strong, popular], "jogada").map((item) => item.key)).toEqual([
      popular.key,
      strong.key,
      lucky.key,
    ]);
  });

  it("usa a build da URL, ou a primeira quando ela não existe", () => {
    const list = [strong, popular];
    expect(selectedBuild(list, popular.key)).toBe(popular);
    expect(selectedBuild(list, "1-2-3")).toBe(strong);
    expect(selectedBuild([], undefined)).toBeUndefined();
  });

  it("lê a ordem da URL e cai na padrão com valor desconhecido", () => {
    expect(parseBuildSort("jogada")).toBe("jogada");
    expect(parseBuildSort("qualquer")).toBe("forte");
    expect(parseBuildSort(undefined)).toBe("forte");
  });
});

describe("shardRowOptions", () => {
  it("mostra os três fragmentos da fileira", () => {
    expect(shardRowOptions(0, 5005)).toEqual([5008, 5005, 5007]);
  });

  it("acrescenta um fragmento escolhido que não está na fileira", () => {
    expect(shardRowOptions(2, 5002)).toEqual([5011, 5013, 5001, 5002]);
  });
});
