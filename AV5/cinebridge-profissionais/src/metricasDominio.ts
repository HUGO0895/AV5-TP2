import client from "prom-client";
import { logEstruturado } from "./logger";
import { registro } from "./observabilidade/metricas";

/** Só o necessário do DataSource do TypeORM (facilita testar com um dublê). */
export interface ConsultaSql {
  query(sql: string): Promise<Array<Record<string, unknown>>>;
}

let fonte: ConsultaSql | undefined;
let registrado = false;

/**
 * Métricas de negócio do serviço de profissionais, lidas do banco a cada scrape do Prometheus:
 * total de profissionais cadastrados e distribuição por especialidade (competência).
 */
export function registrarMetricasDominio(consulta: ConsultaSql): void {
  fonte = consulta;
  if (registrado) return;
  registrado = true;

  new client.Gauge({
    name: "cinebridge_profissionais_total",
    help: "Total de profissionais cadastrados",
    registers: [registro],
    async collect() {
      try {
        const [linha] = (await fonte!.query(`SELECT COUNT(*)::int AS total FROM profissional`)) as Array<{ total: number }>;
        this.set(Number(linha?.total ?? 0));
      } catch (erro) {
        logEstruturado("warn", "metrica_profissionais_indisponivel", { erro: String(erro) });
      }
    },
  });

  new client.Gauge({
    name: "cinebridge_profissionais_por_especialidade",
    help: "Profissionais por especialidade (competência)",
    labelNames: ["especialidade"],
    registers: [registro],
    async collect() {
      try {
        const linhas = (await fonte!.query(
          `SELECT c.nome AS especialidade, COUNT(DISTINCT cp."profissionalId")::int AS total
             FROM competencias_profissionais cp JOIN competencias c ON c.id = cp."competenciaId"
            GROUP BY c.nome`
        )) as Array<{ especialidade: string; total: number }>;
        this.reset();
        for (const l of linhas) this.set({ especialidade: l.especialidade }, Number(l.total));
      } catch (erro) {
        logEstruturado("warn", "metrica_especialidades_indisponivel", { erro: String(erro) });
      }
    },
  });
}
