import { registrarMetricasDominio } from "../metricasDominio";
import { registro } from "../observabilidade/metricas";

beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

describe("métricas de negócio de profissionais", () => {
  it("expõe o total e a distribuição por especialidade lidos do banco a cada scrape", async () => {
    const consultas: string[] = [];
    registrarMetricasDominio({
      query: async (sql) => {
        consultas.push(sql);
        return sql.includes("COUNT(*)") ? [{ total: 32 }] : [{ especialidade: "Direção", total: 7 }, { especialidade: "Edição", total: 5 }];
      },
    });
    const texto = await registro.metrics();
    expect(texto).toContain("cinebridge_profissionais_total 32");
    expect(texto).toContain('cinebridge_profissionais_por_especialidade{especialidade="Direção"} 7');
    expect(texto).toContain('cinebridge_profissionais_por_especialidade{especialidade="Edição"} 5');
  });

  it("trocar a fonte não duplica métricas; falha do banco não derruba o /metrics", async () => {
    registrarMetricasDominio({ query: async () => { throw new Error("banco fora"); } });
    await expect(registro.metrics()).resolves.toContain("cinebridge_profissionais_total");
  });
});
