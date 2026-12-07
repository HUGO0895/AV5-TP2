import fs from "fs";
import os from "os";
import path from "path";
import { lerConfig } from "../infra/config";
import { ambienteFalso } from "../helpers/ambienteFalso";
import RegraCache from "../regras/RegraCache";
import RegraEscalonamento from "../regras/RegraEscalonamento";
import RegraEstrategia from "../regras/RegraEstrategia";
import RegraRetencao from "../regras/RegraRetencao";

const MIN = 60_000;
const cfg = lerConfig();
beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

describe("Regra 1 — troca de estratégia por latência", () => {
  const LAT = "cinebridge_recomendacao_duracao_segundos_sum";
  it("só troca depois de MAIS de 5 min acima de 2 s", async () => {
    const f = ambienteFalso();
    const regra = new RegraEstrategia(f.ambiente, cfg.estrategia);
    f.valores.set(LAT, 2.5);
    await regra.avaliar();
    f.relogio.avancar(4 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(0);
    f.relogio.avancar(2 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toEqual([expect.objectContaining({ tipo: "estrategia", estrategia: "regrasdeorcamento" })]);
    expect(f.auditoria.recentes()[0]).toMatchObject({ regra: "estrategia", acao: "trocar_estrategia", simulado: false });
  });

  it("uma melhora no meio da janela zera a contagem", async () => {
    const f = ambienteFalso();
    const regra = new RegraEstrategia(f.ambiente, cfg.estrategia);
    f.valores.set(LAT, 3);
    await regra.avaliar();
    f.relogio.avancar(4 * MIN);
    f.valores.set(LAT, 0.5);
    await regra.avaliar();
    f.valores.set(LAT, 3);
    f.relogio.avancar(2 * MIN);
    await regra.avaliar();
    f.relogio.avancar(4 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(0);
  });

  it("sem dados de latência (sem tráfego) não faz nada", async () => {
    const f = ambienteFalso();
    const regra = new RegraEstrategia(f.ambiente, cfg.estrategia);
    f.valores.set(LAT, undefined);
    f.relogio.avancar(20 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(0);
  });

  it("depois do período de retenção libera a estratégia (null) para reavaliar", async () => {
    const f = ambienteFalso();
    const regra = new RegraEstrategia(f.ambiente, cfg.estrategia);
    f.valores.set(LAT, 3);
    await regra.avaliar();
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    f.relogio.avancar(5 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(1);
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    expect(f.publicadas[1]).toMatchObject({ tipo: "estrategia", estrategia: null });
  });

  it("em simulação audita mas não publica", async () => {
    const f = ambienteFalso({ simulacao: true });
    const regra = new RegraEstrategia(f.ambiente, cfg.estrategia);
    f.valores.set(LAT, 3);
    await regra.avaliar();
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(0);
    expect(f.auditoria.recentes()[0].simulado).toBe(true);
  });

  it("a consulta exclui a estratégia rápida", () => {
    const regra = new RegraEstrategia(ambienteFalso().ambiente, cfg.estrategia);
    expect(regra.consultaLatencia()).toContain('algoritmo!="regrasdeorcamento"');
  });
});

describe("Regra 2 — ajuste dinâmico do cache", () => {
  it("acerto < 30%: dobra expiração e tamanho", async () => {
    const f = ambienteFalso();
    const regra = new RegraCache(f.ambiente, cfg.cache);
    f.valores.set("cinebridge_cache_acertos_total", 0.1);
    await regra.avaliar();
    expect(f.publicadas[0]).toMatchObject({ tipo: "cache", ttlMs: 120_000, maxEntradas: 1000 });
  });

  it("acerto > 80%: reduz a expiração", async () => {
    const f = ambienteFalso();
    const regra = new RegraCache(f.ambiente, cfg.cache);
    f.valores.set("cinebridge_cache_acertos_total", 0.95);
    await regra.avaliar();
    expect(f.publicadas[0]).toMatchObject({ tipo: "cache", ttlMs: 30_000 });
  });

  it("entre 30% e 80% não mexe", async () => {
    const f = ambienteFalso();
    const regra = new RegraCache(f.ambiente, cfg.cache);
    f.valores.set("cinebridge_cache_acertos_total", 0.5);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(0);
  });

  it("respeita o esfriamento entre ajustes e os limites máximos", async () => {
    const f = ambienteFalso();
    const regra = new RegraCache(f.ambiente, cfg.cache);
    f.valores.set("cinebridge_cache_acertos_total", 0.05);
    await regra.avaliar();
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(1);
    for (let i = 0; i < 20; i++) { f.relogio.avancar(6 * MIN); await regra.avaliar(); }
    expect(regra.estado.ttlMs).toBe(cfg.cache.ttlMaxMs);
    expect(regra.estado.maxEntradas).toBe(cfg.cache.maxMaximo);
    const n = f.publicadas.length;
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(n); // já no teto: nada novo
  });

  it("sem tráfego (sem dados) não faz nada", async () => {
    const f = ambienteFalso();
    await new RegraCache(f.ambiente, cfg.cache).avaliar();
    expect(f.publicadas).toHaveLength(0);
  });
});

describe("Regra 3 — escalonamento horizontal", () => {
  const servicos = { ...cfg.escalonamento, servicos: ["cinebridge-api"] };
  const chave = 'compose_service="cinebridge-api"';

  it("CPU > 70% por mais de 10 min sobe uma réplica", async () => {
    const f = ambienteFalso();
    const regra = new RegraEscalonamento(f.ambiente, servicos);
    f.valores.set(chave, 85);
    await regra.avaliar();
    f.relogio.avancar(9 * MIN);
    await regra.avaliar();
    expect(f.replicas.get("cinebridge-api") ?? []).toHaveLength(0);
    f.relogio.avancar(2 * MIN);
    await regra.avaliar();
    expect(f.replicas.get("cinebridge-api")).toHaveLength(1);
    expect(f.auditoria.recentes()[0]).toMatchObject({ acao: "subir_replica" });
  });

  it("não passa de MAX_REPLICAS (original + extras)", async () => {
    const f = ambienteFalso();
    const regra = new RegraEscalonamento(f.ambiente, { ...servicos, maxReplicas: 2 });
    f.valores.set(chave, 90);
    for (let i = 0; i < 6; i++) { await regra.avaliar(); f.relogio.avancar(11 * MIN); await regra.avaliar(); }
    expect(f.replicas.get("cinebridge-api")).toHaveLength(1);
  });

  it("CPU < 30% remove as réplicas extras", async () => {
    const f = ambienteFalso();
    f.replicas.set("cinebridge-api", ["cinebridge-api-replica-1", "cinebridge-api-replica-2"]);
    const regra = new RegraEscalonamento(f.ambiente, servicos);
    f.valores.set(chave, 10);
    await regra.avaliar();
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    expect(f.replicas.get("cinebridge-api")).toHaveLength(1);
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    f.relogio.avancar(6 * MIN);
    await regra.avaliar();
    expect(f.replicas.get("cinebridge-api")).toHaveLength(0);
    f.relogio.avancar(6 * MIN);
    await regra.avaliar(); // sem extras: não tenta remover
    expect(f.auditoria.recentes().filter((a) => a.acao === "remover_replica")).toHaveLength(2);
  });

  it("CPU intermediária zera as contagens", async () => {
    const f = ambienteFalso();
    const regra = new RegraEscalonamento(f.ambiente, servicos);
    f.valores.set(chave, 85);
    await regra.avaliar();
    f.relogio.avancar(8 * MIN);
    f.valores.set(chave, 50);
    await regra.avaliar();
    f.valores.set(chave, 85);
    f.relogio.avancar(8 * MIN);
    await regra.avaliar();
    expect(f.replicas.get("cinebridge-api") ?? []).toHaveLength(0);
  });

  it("a consulta usa o rótulo do serviço do compose", () => {
    expect(RegraEscalonamento.consultaCpu("x")).toContain('container_label_com_docker_compose_service="x"');
  });
});

describe("Regra 4 — retenção de logs e amostragem de traces", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "gov-")); });
  const MB = 1024 * 1024;
  const config = () => ({ ...cfg.retencao, arquivoLoki: path.join(dir, "overrides.yaml"), limiteLokiMb: 100, limiteJaegerMb: 100 });

  it("Loki acima do limite: grava retenção menor no arquivo de overrides", async () => {
    const f = ambienteFalso();
    f.volumes.set("loki-data", 300 * MB);
    const regra = new RegraRetencao(f.ambiente, config());
    await regra.avaliar();
    expect(fs.readFileSync(path.join(dir, "overrides.yaml"), "utf8")).toContain("retention_period: 84h");
    expect(f.auditoria.recentes()[0]).toMatchObject({ acao: "ajustar_retencao_logs" });
  });

  it("Loki com pouco uso amplia a retenção de volta até o padrão", async () => {
    const f = ambienteFalso();
    f.volumes.set("loki-data", 300 * MB);
    const regra = new RegraRetencao(f.ambiente, config());
    await regra.avaliar();
    f.volumes.set("loki-data", 10 * MB);
    await regra.avaliar();
    await regra.avaliar();
    expect(regra.estado.retencaoLokiHoras).toBe(168);
  });

  it("Jaeger acima do limite: manda reduzir a amostragem; abaixo da metade, aumentar", async () => {
    const f = ambienteFalso();
    f.volumes.set("jaeger-data", 500 * MB);
    const regra = new RegraRetencao(f.ambiente, config());
    await regra.avaliar();
    expect(f.publicadas[0]).toMatchObject({ tipo: "amostragem", razao: 0.5 });
    f.volumes.set("jaeger-data", 1 * MB);
    await regra.avaliar();
    expect(f.publicadas[1]).toMatchObject({ tipo: "amostragem", razao: 1 });
  });

  it("não reduz além do mínimo e ignora volume desconhecido", async () => {
    const f = ambienteFalso();
    const regra = new RegraRetencao(f.ambiente, config());
    await regra.avaliar();
    expect(f.publicadas).toHaveLength(0);
    f.volumes.set("jaeger-data", 900 * MB);
    for (let i = 0; i < 10; i++) await regra.avaliar();
    expect(regra.estado.amostragem).toBe(cfg.retencao.amostragemMin);
  });

  it("simulação não escreve arquivo nem publica", async () => {
    const f = ambienteFalso({ simulacao: true });
    f.volumes.set("loki-data", 300 * MB);
    f.volumes.set("jaeger-data", 300 * MB);
    await new RegraRetencao(f.ambiente, config()).avaliar();
    expect(fs.existsSync(path.join(dir, "overrides.yaml"))).toBe(false);
    expect(f.publicadas).toHaveLength(0);
  });
});
