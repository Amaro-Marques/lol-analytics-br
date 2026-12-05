import { createDb, type DbConnection } from "@lol/db/client";

let connection: DbConnection | undefined;

/**
 * Conexão do servidor, criada na primeira consulta e reaproveitada entre renderizações.
 * Só roda no servidor: o DATABASE_URL nunca vai para o navegador.
 */
export function getDb(): DbConnection["db"] {
  if (connection === undefined) {
    const url = process.env.DATABASE_URL;
    if (url === undefined || url === "") {
      throw new Error("DATABASE_URL ausente: o site lê as estatísticas do banco.");
    }
    connection = createDb(url, 5);
  }
  return connection.db;
}
