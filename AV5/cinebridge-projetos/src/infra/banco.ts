import "reflect-metadata";
import { DataSource, EntitySchema, MigrationInterface } from "typeorm";
import { ConfigBanco } from "./config";
import { logEstruturado } from "../logger";

type Classe = new (...args: any[]) => any;

export function criarDataSource(config: ConfigBanco, entidades: Array<Classe | EntitySchema>, migracoes: Array<new () => MigrationInterface>): DataSource {
  return new DataSource({
    type: "postgres",
    ...config,
    entities: entidades as any[],
    migrations: migracoes,
    synchronize: false, // o esquema é criado apenas pelas migrations versionadas
    logging: false,
  });
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Conecta (com retry, pois o Postgres pode estar iniciando) e aplica as migrations pendentes. */
export async function inicializarBanco(ds: DataSource, tentativas = 30, esperaMs = 2000): Promise<void> {
  let ultimo: unknown;
  for (let i = 1; i <= tentativas; i++) {
    try {
      await ds.initialize();
      const aplicadas = await ds.runMigrations();
      logEstruturado("info", "banco_pronto", { banco: String(ds.options.database), migrations: aplicadas.map((m) => m.name) });
      return;
    } catch (erro) {
      ultimo = erro;
      if (ds.isInitialized) await ds.destroy();
      logEstruturado("warn", "banco_aguardando", { tentativa: i, de: tentativas, erro: String(erro) });
      if (i < tentativas) await dormir(esperaMs);
    }
  }
  throw new Error(`Banco indisponível: ${String(ultimo)}`);
}

export async function bancoSaudavel(ds: DataSource): Promise<boolean> {
  try {
    await ds.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
