import { FastifyInstance } from "fastify";
import { Papel } from "../Equipe/Enum/papel";
import CacheDecorator from "../decorator/CacheDecorator";
import RecomendadorBase from "../decorator/RecomendadorBase";
import { ConfiguracaoDinamica, configuracao, LIMITES } from "../configuracao/ConfiguracaoDinamica";
import { novaCompetencia, novoProfissional, novoProjeto } from "../helpers/factories";
import { poolPequeno } from "../helpers/pool";
import ObservadorMetricas from "../Observer/ObservadorMetricas";
import EventoRecomendacao, { TiposEvento } from "../Observer/EventoRecomendacao";
import Equipe from "../Equipe/Modelo/equipe";
import EstrategiaMedida from "../observabilidade/EstrategiaMedida";
import { registro } from "../observabilidade/metricas";
import { construirServidor } from "../server";
import ServiceRecomendacao from "../servico/ServiceRecomendacao";
import SistemaRecomendacao from "../SistemaRecomendacao/SistemaRecomendacao";
import { criarEstrategia, estrategiasDisponiveis } from "../Strategy/StrategyFactory";

beforeEach(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { configuracao.definirEstrategiaForcada(null, estrategiasDisponiveis); configuracao.definirCache({ ttlMs: 60_000, maxEntradas: 500, ativo: true }); jest.restoreAllMocks(); });

const valor = async (nome: string, rotulos: Record<string, string> = {}) => {
  const base = nome.replace(/_(count|sum|bucket)$/, "");
  const m = await registro.getSingleMetric(base)!.get();
  return m.values
    .filter((v) => ((v as any).metricName ?? nome) === nome && Object.entries(rotulos).every(([k, x]) => v.labels[k] === x))
    .reduce((a, v) => a + v.value, 0);
};

describe("ConfiguracaoDinamica", () => {
  it("valores iniciais, limites e leitura do ambiente", () => {
    const c = new ConfiguracaoDinamica({ cacheTtlMs: 1, cacheMaxEntradas: 10_000_000, cachePadrao: true });
    expect(c.cacheTtlMs).toBe(LIMITES.ttlMinMs);
    expect(c.cacheMaxEntradas).toBe(LIMITES.maxMaxEntradas);
    expect(c.cachePadrao).toBe(true);
    expect(c.cacheAtivo).toBe(true);
    expect(c.instantaneo().estrategiaForcada).toBeNull();
  });

  it("impõe estratégia, troca o nome nos pedidos e preserva decoradores/cache", () => {
    const c = new ConfiguracaoDinamica();
    expect(c.resolverEstrategia("similiaridadecosseno", { k: 1 })).toMatchObject({ nome: "similiaridadecosseno", substituida: false });
    expect(c.definirEstrategiaForcada("RegrasDeOrcamento", estrategiasDisponiveis, "latência", "teste")).toBe(true);
    const r = c.resolverEstrategia("similiaridadecosseno", { k: 1, decoradores: ["cache"], cache: { ttlMs: 5 } });
    expect(r).toEqual({ nome: "regrasdeorcamento", parametros: { decoradores: ["cache"], cache: { ttlMs: 5 } }, substituida: true });
    expect(c.resolverEstrategia("regrasdeorcamento").substituida).toBe(false);
    expect(c.definirEstrategiaForcada(null, estrategiasDisponiveis)).toBe(true);
    expect(c.estrategiaForcada).toBeNull();
  });

  it("recusa estratégia desconhecida sem alterar nada", () => {
    const c = new ConfiguracaoDinamica();
    expect(c.definirEstrategiaForcada("inexistente", estrategiasDisponiveis)).toBe(false);
    expect(c.estrategiaForcada).toBeNull();
  });

  it("ajusta cache com limites e ignora valores inválidos", () => {
    const c = new ConfiguracaoDinamica();
    c.definirCache({ ttlMs: 120_000, maxEntradas: 1000, ativo: false });
    expect(c.instantaneo()).toMatchObject({ cacheTtlMs: 120_000, cacheMaxEntradas: 1000, cacheAtivo: false });
    c.definirCache({ ttlMs: 10 ** 12, maxEntradas: 1 });
    expect(c.cacheTtlMs).toBe(LIMITES.ttlMaxMs);
    expect(c.cacheMaxEntradas).toBe(LIMITES.maxMinEntradas);
    c.definirCache({ ttlMs: NaN, maxEntradas: "x" as any });
    expect(c.cacheTtlMs).toBe(LIMITES.ttlMaxMs);
  });
});

describe("CacheDecorator com configuração dinâmica", () => {
  const profs = () => Array.from({ length: 6 }, (_, i) => novoProfissional({ id: `p${i}`, nome: `P${i}`, competencias: [novaCompetencia("Direção", 3 + (i % 3))] }));
  const projeto = (id: string) => novoProjeto({ id, competenciasPorPapel: { [Papel.DIRETOR]: [novaCompetencia("Direção", 5)] } });

  it("usa o TTL da configuração (que pode mudar sem recriar o decorator)", () => {
    const relogio = { t: 0 };
    const c = new CacheDecorator(new RecomendadorBase(), { agora: () => relogio.t });
    c.recomendar(projeto("1"), profs());
    relogio.t = 30_000;
    c.recomendar(projeto("1"), profs());
    expect(c.acertos).toBe(1);
    configuracao.definirCache({ ttlMs: 10_000 });
    relogio.t = 50_000;
    c.recomendar(projeto("1"), profs());
    expect([c.acertos, c.erros]).toEqual([1, 2]);
  });

  it("TTL passado no pedido tem prioridade sobre a configuração", () => {
    const relogio = { t: 0 };
    const c = new CacheDecorator(new RecomendadorBase(), { ttlMs: 100, agora: () => relogio.t });
    c.recomendar(projeto("1"), profs());
    relogio.t = 200;
    c.recomendar(projeto("1"), profs());
    expect(c.erros).toBe(2);
  });

  it("cache cheio descarta a entrada mais antiga", () => {
    const c = new CacheDecorator(new RecomendadorBase(), { maxEntradas: 2 });
    for (const id of ["1", "2", "3"]) c.recomendar(projeto(id), profs());
    c.recomendar(projeto("3"), profs());
    c.recomendar(projeto("1"), profs());
    expect([c.acertos, c.erros]).toEqual([1, 4]);
  });

  it("cache desligado só repassa a chamada (sem contar acerto nem erro)", () => {
    configuracao.definirCache({ ativo: false });
    const c = new CacheDecorator(new RecomendadorBase());
    c.recomendar(projeto("1"), profs());
    c.recomendar(projeto("1"), profs());
    expect([c.acertos, c.erros]).toEqual([0, 0]);
  });

  it("cache padrão (CACHE_RECOMENDACAO_PADRAO) é aplicado mesmo sem pedir decoradores", () => {
    const c = new ConfiguracaoDinamica({ cachePadrao: true });
    expect(c.cachePadrao).toBe(true);
    // A fábrica usa a configuração global: simula ligando o campo.
    (configuracao as any).estado.cachePadrao = true;
    const a = criarEstrategia("similiaridadecosseno", { semente: 1 });
    const b = criarEstrategia("similiaridadecosseno", { semente: 1 });
    (configuracao as any).estado.cachePadrao = false;
    expect(a).toBe(b);
    expect(a).toBeInstanceOf(CacheDecorator);
  });
});

describe("ObservadorMetricas", () => {
  const evento = (tipo: string, projetoId: string, status = "formada") => { const e = new EventoRecomendacao(tipo, new Equipe(new Date(), status, []), "t"); e.projetoId = projetoId; return e; };

  it("conta convites e mede o tempo de formação da equipe (primeira recomendação → confirmação)", async () => {
    let agora = 0;
    const o = new ObservadorMetricas(() => agora);
    const antesAceitos = await valor("cinebridge_convites_total", { resultado: "aceito" });
    const antesRecusados = await valor("cinebridge_convites_total", { resultado: "recusado" });
    const antesFormacao = await valor("cinebridge_equipe_formacao_segundos_count");
    o.atualizar(evento(TiposEvento.RECOMENDACAO, "9"));
    agora = 90_000;
    o.atualizar(evento(TiposEvento.RECOMENDACAO, "9"));
    o.atualizar(evento(TiposEvento.CONVITE_RECUSADO, "9"));
    o.atualizar(evento(TiposEvento.MEMBRO_SUBSTITUIDO, "9"));
    o.atualizar(evento(TiposEvento.CONVITE_ACEITO, "9"));
    o.atualizar(evento(TiposEvento.EQUIPE_CONFIRMADA, "9", "confirmada"));
    o.atualizar(evento(TiposEvento.EQUIPE_CONFIRMADA, "sem-inicio", "confirmada"));
    expect(await valor("cinebridge_convites_total", { resultado: "aceito" })).toBe(antesAceitos + 1);
    expect(await valor("cinebridge_convites_total", { resultado: "recusado" })).toBe(antesRecusados + 1);
    expect(await valor("cinebridge_equipe_formacao_segundos_count")).toBe(antesFormacao + 1);
    expect(await valor("cinebridge_equipe_formacao_segundos_sum")).toBeGreaterThanOrEqual(90);
  });

  it("limita a memória dos inícios pendentes", () => {
    const o = new ObservadorMetricas(() => 0, 2);
    for (const id of ["1", "2", "3"]) o.atualizar(evento(TiposEvento.RECOMENDACAO, id));
    expect((o as any).inicios.size).toBe(2);
  });
});

describe("EstrategiaMedida", () => {
  it("mede o tempo do algoritmo mesmo quando ele falha", async () => {
    const antes = await valor("cinebridge_algoritmo_execucao_segundos_count", { algoritmo: "teste" });
    const m = new EstrategiaMedida("teste", { recomendar: () => { throw new Error("x"); } });
    expect(() => m.recomendar({} as any, [])).toThrow("x");
    expect(await valor("cinebridge_algoritmo_execucao_segundos_count", { algoritmo: "teste" })).toBe(antes + 1);
  });
});

describe("API: governança altera o comportamento e as métricas aparecem em /metrics", () => {
  let app: FastifyInstance;
  const corpo = (extra: Record<string, unknown> = {}) => ({
    id: 1, genero: "DRAMA", tipo: "FICÇÃO", duracaoMin: 90, orcamento: 300000, prazo: "2026-06-01T00:00:00.000Z",
    competencias: { DIRETOR: [{ nome: "Direção", nivel: 5 }], EDITOR: [{ nome: "Edição", nivel: 5 }] },
    estrategia: "similiaridadecosseno", ...extra,
  });
  beforeEach(() => { app = construirServidor(new ServiceRecomendacao({ buscarTodos: async () => poolPequeno() }, new SistemaRecomendacao([new ObservadorMetricas()])), { logger: false }); });
  afterEach(async () => { await app.close(); });

  it("registra duração, qualidade e cobertura por algoritmo", async () => {
    const r = await app.inject({ method: "POST", url: "/", payload: corpo() as any });
    expect(r.statusCode).toBe(200);
    const m = (await app.inject("/metrics")).body;
    expect(m).toContain('cinebridge_recomendacao_duracao_segundos_count{algoritmo="similiaridadecosseno",operacao="recomendacao"}');
    expect(m).toContain('cinebridge_recomendacoes_total{algoritmo="similiaridadecosseno",operacao="recomendacao",resultado="ok"}');
    expect(m).toContain("cinebridge_recomendacao_pontuacao_count");
    expect(m).toContain("cinebridge_recomendacao_cobertura_ratio_count");
    expect(m).toContain("cinebridge_algoritmo_execucao_segundos_count");
    expect(m).toContain("cinebridge_config_cache_ttl_ms");
  });

  it("com estratégia imposta pela governança, o pedido roda na estratégia rápida", async () => {
    configuracao.definirEstrategiaForcada("regrasdeorcamento", estrategiasDisponiveis, "teste");
    const r = await app.inject({ method: "POST", url: "/", payload: corpo({ parametros: { qualquer: 1 } }) as any });
    expect(r.statusCode).toBe(200);
    const m = (await app.inject("/metrics")).body;
    expect(m).toContain('cinebridge_recomendacoes_total{algoritmo="regrasdeorcamento",operacao="recomendacao",resultado="ok"}');
    expect(m).toContain('cinebridge_estrategia_substituicoes_total{de="similiaridadecosseno",para="regrasdeorcamento"}');
    expect(m).toContain('cinebridge_config_estrategia_forcada{estrategia="regrasdeorcamento"} 1');
  });

  it("pedido que falha conta como erro", async () => {
    const quebrado = construirServidor(new ServiceRecomendacao({ buscarTodos: async () => { throw new Error("fora"); } }, new SistemaRecomendacao([]), { tentativas: 1 }), { logger: false });
    const r = await quebrado.inject({ method: "POST", url: "/", payload: corpo() as any });
    expect(r.statusCode).toBeGreaterThanOrEqual(500);
    expect(await valor("cinebridge_recomendacoes_total", { resultado: "erro" })).toBeGreaterThanOrEqual(1);
    await quebrado.close();
  });
});
