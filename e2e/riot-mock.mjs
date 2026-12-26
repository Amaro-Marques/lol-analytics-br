/**
 * Servidor falso da Riot, só para o Playwright. Não fala com a API real.
 * Sobe em RIOT_MOCK_PORT (padrão 4010) e responde os endpoints que o site chama.
 */
import { createServer } from "node:http";

const port = Number(process.env.RIOT_MOCK_PORT ?? 4010);
const player = { puuid: "puuid-e2e", gameName: "E2E", tagLine: "BR1" };

/** 16 letras largas, o pior caso de Riot ID para a partida ao vivo em tela estreita. */
const wideName = "W".repeat(16);

const roster = Array.from({ length: 10 }, (_, index) => {
  const blue = index < 5;
  return {
    puuid: index === 0 ? player.puuid : `puuid-e2e-${index}`,
    gameName: index === 0 ? player.gameName : index === 9 ? wideName : `Aliado${index}`,
    tagLine: "BR1",
    teamId: blue ? 100 : 200,
    championId: index === 0 ? 103 : 20 + index,
    spell1Id: index === 1 || index === 6 ? 11 : 4,
    spell2Id: index === 1 || index === 6 ? 4 : 14,
    win: blue,
  };
});

function perks() {
  const selection = (perk) => ({ perk, var1: 0, var2: 0, var3: 0 });
  return {
    statPerks: { defense: 5001, flex: 5008, offense: 5005 },
    styles: [
      {
        description: "primaryStyle",
        style: 8000,
        selections: [selection(8010), selection(9111), selection(9104), selection(8299)],
      },
      {
        description: "subStyle",
        style: 8400,
        selections: [selection(8444), selection(8451)],
      },
    ],
  };
}

function match() {
  return {
    metadata: {
      matchId: "BR1_E2E_1",
      dataVersion: "2",
      participants: roster.map((member) => member.puuid),
    },
    info: {
      gameCreation: 1_700_000_000_000,
      gameDuration: 1800,
      gameId: 999,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameVersion: "16.99.1",
      mapId: 11,
      platformId: "BR1",
      queueId: 420,
      participants: roster.map((member) => ({
        puuid: member.puuid,
        teamId: member.teamId,
        championId: member.championId,
        championName: member.puuid === player.puuid ? "Ahri" : `Campeão ${member.championId}`,
        teamPosition: member.puuid === player.puuid ? "MIDDLE" : "TOP",
        win: member.win,
        kills: 5,
        deaths: 2,
        assists: 8,
        summoner1Id: member.spell1Id,
        summoner2Id: member.spell2Id,
        item0: 0,
        item1: 0,
        item2: 0,
        item3: 0,
        item4: 0,
        item5: 0,
        item6: 0,
        perks: perks(),
      })),
      teams: [
        { teamId: 100, win: true, bans: [] },
        { teamId: 200, win: false, bans: [] },
      ],
    },
  };
}

function activeGame() {
  return {
    gameId: 42,
    gameMode: "CLASSIC",
    gameType: "MATCHED_GAME",
    gameStartTime: Date.now() - 60_000,
    gameLength: 60,
    gameQueueConfigId: 420,
    participants: roster.map((member) => ({
      puuid: member.puuid,
      teamId: member.teamId,
      championId: member.championId,
      bot: false,
      riotId: `${member.gameName}#${member.tagLine}`,
      spell1Id: member.spell1Id,
      spell2Id: member.spell2Id,
      perks: { perkIds: [8010], perkStyle: 8000, perkSubStyle: 8400 },
    })),
    bannedChampions: [],
  };
}

function league(puuid) {
  return [
    {
      queueType: "RANKED_SOLO_5x5",
      tier: "DIAMOND",
      rank: "I",
      leaguePoints: 75,
      wins: 100,
      losses: 80,
      puuid,
    },
  ];
}

/** Conta que existe na ACCOUNT-V1 e não tem invocador de LoL na região. */
const withoutLol = { puuid: "e2e-sem-lol", gameName: "SemLol", tagLine: "BR1" };

/** Nível do jogador. Um teste muda para conferir a atualização do perfil. */
let summonerLevel = 42;

function summoner(puuid) {
  return {
    puuid,
    profileIconId: 29,
    revisionDate: 1,
    summonerLevel,
  };
}

function send(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(body === undefined ? "" : JSON.stringify(body));
}

function route(pathname) {
  const level = pathname.match(/^\/__e2e__\/level\/(\d+)$/);
  if (level) {
    summonerLevel = Number(level[1]);
    return { status: 200, body: { summonerLevel } };
  }

  const accountById = pathname.match(
    /^\/riot\/account\/v1\/accounts\/by-riot-id\/([^/]+)\/([^/]+)$/,
  );
  if (accountById) {
    const name = decodeURIComponent(accountById[1] ?? "").toLowerCase();
    const tag = decodeURIComponent(accountById[2] ?? "").toLowerCase();
    const member = [...roster, withoutLol].find(
      (item) => item.gameName.toLowerCase() === name && item.tagLine.toLowerCase() === tag,
    );
    if (member) {
      return {
        status: 200,
        body: { puuid: member.puuid, gameName: member.gameName, tagLine: member.tagLine },
      };
    }
    return { status: 404, body: { status: { message: "Not found", status_code: 404 } } };
  }

  const accountByPuuid = pathname.match(/^\/riot\/account\/v1\/accounts\/by-puuid\/([^/]+)$/);
  if (accountByPuuid) {
    const puuid = decodeURIComponent(accountByPuuid[1] ?? "");
    const member = roster.find((item) => item.puuid === puuid);
    if (!member) return { status: 404, body: {} };
    return { status: 200, body: { puuid, gameName: member.gameName, tagLine: member.tagLine } };
  }

  const summonerByPuuid = pathname.match(/^\/lol\/summoner\/v4\/summoners\/by-puuid\/([^/]+)$/);
  if (summonerByPuuid) {
    const puuid = decodeURIComponent(summonerByPuuid[1] ?? "");
    if (puuid === withoutLol.puuid) return { status: 404, body: {} };
    return { status: 200, body: summoner(puuid) };
  }

  const leagueByPuuid = pathname.match(/^\/lol\/league\/v4\/entries\/by-puuid\/([^/]+)$/);
  if (leagueByPuuid) {
    return { status: 200, body: league(decodeURIComponent(leagueByPuuid[1] ?? "")) };
  }

  if (/^\/lol\/match\/v5\/matches\/by-puuid\/[^/]+\/ids$/.test(pathname)) {
    return { status: 200, body: ["BR1_E2E_1"] };
  }

  const matchById = pathname.match(/^\/lol\/match\/v5\/matches\/([^/]+)$/);
  if (matchById && !pathname.endsWith("/timeline")) {
    return { status: 200, body: match() };
  }

  const live = pathname.match(/^\/lol\/spectator\/v5\/active-games\/by-summoner\/([^/]+)$/);
  if (live) {
    const puuid = decodeURIComponent(live[1] ?? "");
    if (puuid !== player.puuid) return { status: 404, body: {} };
    return { status: 200, body: activeGame() };
  }

  if (/^\/lol\/champion-mastery\/v4\/champion-masteries\/by-puuid\/[^/]+$/.test(pathname)) {
    return {
      status: 200,
      body: [{ championId: 103, championLevel: 7, championPoints: 100_000 }],
    };
  }

  return { status: 404, body: { status: { message: pathname, status_code: 404 } } };
}

const server = createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  const result = route(pathname);
  if (result.status === 404) console.error(`riot-mock 404 ${pathname}`);
  send(response, result.status, result.body);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`riot-mock em http://127.0.0.1:${port}`);
});
