import client from "prom-client";
import { logEstruturado } from "./logger";
import { registro } from "./observabilidade/metricas";

export interface ConsultaSql {
  query(sql: string): Promise<Array<Record<string, unknown>>>;
}

let fonte: ConsultaSql | undefined;
let registrado = false;

/** Comissão da plataforma sobre o orçamento dos projetos ativos: define a "receita potencial" (COMISSAO_PLATAFORMA, padrão 5%). */
export const comissaoPlataforma = (): number => {
  const v = Number(process.env.COMISSAO_PLATAFORMA ?? 0.05);
  return Number.isFinite(v) && v >= 0 ? v : 0.05;
};

/** Métricas de negócio lidas do banco a cada scrape: projetos ativos por gênero, por status e receita potencial. */
export function registrarMetricasDominio(consulta: ConsultaSql): void {
  fonte = consulta;
  if (registrado) return;
  registrado = true;

  new client.Gauge({
    name: "cinebridge_projetos_ativos",
    help: "Projetos em andamento por gênero",
    labelNames: ["genero"],
    registers: [registro],
    async collect() {
      try {
        const linhas = (await fonte!.query(
          `SELECT genero, COUNT(*)::int AS total FROM projetos WHERE status = 'EM_ANDAMENTO' GROUP BY genero`
        )) as Array<{ genero: string; total: number }>;
        this.reset();
        for (const l of linhas) this.set({ genero: l.genero }, Number(l.total));
      } catch (erro) {
        logEstruturado("warn", "metrica_projetos_ativos_indisponivel", { erro: String(erro) });
      }
    },
  });

  new client.Gauge({
    name: "cinebridge_projetos_por_status",
    help: "Projetos por status",
    labelNames: ["status"],
    registers: [registro],
    async collect() {
      try {
        const linhas = (await fonte!.query(`SELECT status, COUNT(*)::int AS total FROM projetos GROUP BY status`)) as Array<{ status: string; total: number }>;
        this.reset();
        for (const l of linhas) this.set({ status: l.status }, Number(l.total));
      } catch (erro) {
        logEstruturado("warn", "metrica_projetos_status_indisponivel", { erro: String(erro) });
      }
    },
  });

  new client.Gauge({
    name: "cinebridge_orcamento_projetos_ativos_reais",
    help: "Soma do orçamento dos projetos em andamento (R$)",
    registers: [registro],
    async collect() {
      try {
        const [linha] = (await fonte!.query(`SELECT COALESCE(SUM(orcamento), 0)::float8 AS soma FROM projetos WHERE status = 'EM_ANDAMENTO'`)) as Array<{ soma: number }>;
        this.set(Number(linha?.soma ?? 0));
      } catch (erro) {
        logEstruturado("warn", "metrica_orcamento_indisponivel", { erro: String(erro) });
      }
    },
  });

  new client.Gauge({
    name: "cinebridge_receita_potencial_reais",
    help: "Receita potencial da plataforma: comissão sobre o orçamento dos projetos em andamento (R$)",
    registers: [registro],
    async collect() {
      try {
        const [linha] = (await fonte!.query(`SELECT COALESCE(SUM(orcamento), 0)::float8 AS soma FROM projetos WHERE status = 'EM_ANDAMENTO'`)) as Array<{ soma: number }>;
        this.set(Number(linha?.soma ?? 0) * comissaoPlataforma());
      } catch (erro) {
        logEstruturado("warn", "metrica_receita_indisponivel", { erro: String(erro) });
      }
    },
  });
}
