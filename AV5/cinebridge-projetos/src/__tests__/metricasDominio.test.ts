import { comissaoPlataforma, registrarMetricasDominio } from "../metricasDominio";
import { registro } from "../observabilidade/metricas";

beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

describe("métricas de negócio de projetos", () => {
  it("expõe projetos ativos por gênero, por status, orçamento e receita potencial (comissão sobre o orçamento)", async () => {
    process.env.COMISSAO_PLATAFORMA = "0.1";
    registrarMetricasDominio({
      query: async (sql) => {
        if (sql.includes("GROUP BY genero")) return [{ genero: "DRAMA", total: 3 }, { genero: "COMÉDIA", total: 1 }];
        if (sql.includes("GROUP BY status")) return [{ status: "EM_ANDAMENTO", total: 4 }, { status: "FINALIZADO", total: 2 }];
        return [{ soma: 1_000_000 }];
      },
    });
    const texto = await registro.metrics();
    expect(texto).toContain('cinebridge_projetos_ativos{genero="DRAMA"} 3');
    expect(texto).toContain('cinebridge_projetos_por_status{status="FINALIZADO"} 2');
    expect(texto).toContain("cinebridge_orcamento_projetos_ativos_reais 1000000");
    expect(texto).toContain("cinebridge_receita_potencial_reais 100000");
    delete process.env.COMISSAO_PLATAFORMA;
  });

  it("comissão inválida volta ao padrão de 5%; falha do banco não derruba o /metrics", async () => {
    process.env.COMISSAO_PLATAFORMA = "abc";
    expect(comissaoPlataforma()).toBe(0.05);
    delete process.env.COMISSAO_PLATAFORMA;
    registrarMetricasDominio({ query: async () => { throw new Error("fora"); } });
    await expect(registro.metrics()).resolves.toContain("cinebridge_projetos_ativos");
  });
});
