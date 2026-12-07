import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import fastify from "fastify";
import { logEstruturado, logger, SERVICO } from "../logger";
import { comSpanDePublicacao, comSpanDeRpc, extrairContexto, injetarContexto, instrumentarConsumo } from "../observabilidade/amqp";
import { EXCHANGE_CONFIGURACAO, iniciarConfiguracaoRemota, processarMensagemConfiguracao } from "../observabilidade/configuracaoRemota";
import { coletarMetricasPadrao, mensagensProcessadas, registrarMetricas, registro } from "../observabilidade/metricas";
import { AmostradorDinamico, amostrador, desligarTracing, iniciarTracing } from "../observabilidade/tracing";

const exportador = new InMemorySpanExporter();
const provedor = new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exportador)] });
const gerenciador = new AsyncLocalStorageContextManager().enable();
context.setGlobalContextManager(gerenciador);
propagation.setGlobalPropagator(new W3CTraceContextPropagator());
trace.setGlobalTracerProvider(provedor);

beforeEach(() => exportador.reset());
afterAll(async () => { await provedor.shutdown(); gerenciador.disable(); });

describe("logger (pino, JSON estruturado)", () => {
  let linhas: any[];
  beforeEach(() => {
    linhas = [];
    jest.spyOn(console, "log").mockImplementation((s: string) => { linhas.push(JSON.parse(s)); });
  });
  afterEach(() => jest.restoreAllMocks());

  it("gera uma linha JSON com timestamp, nível, serviço, mensagem e metadados", () => {
    logEstruturado("warn", "algo_aconteceu", { chave: 1 });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ nivel: "warn", servico: SERVICO, mensagem: "algo_aconteceu", evento: "algo_aconteceu", chave: 1 });
    expect(new Date(linhas[0].timestamp).toISOString()).toBe(linhas[0].timestamp);
  });

  it("dentro de um span, traz o correlationId (= traceId) e o spanId", () => {
    const span = trace.getTracer("t").startSpan("req");
    context.with(trace.setSpan(context.active(), span), () => logger.info("dentro"));
    span.end();
    expect(linhas[0].correlationId).toBe(span.spanContext().traceId);
    expect(linhas[0].traceId).toBe(span.spanContext().traceId);
    expect(linhas[0].spanId).toBe(span.spanContext().spanId);
  });

  it("fora de um span não inventa correlationId", () => {
    logEstruturado("info", "sem_trace");
    expect(linhas[0].correlationId).toBeUndefined();
  });
});

describe("métricas HTTP (prom-client)", () => {
  it("GET /metrics expõe contadores, histogramas e métricas padrão do Node (heap)", async () => {
    const app = fastify();
    registrarMetricas(app);
    app.get("/ok/:id", async () => ({ ok: true }));
    await app.inject("/ok/1");
    await app.inject("/ok/2");
    await app.inject("/nao-existe");
    const r = await app.inject("/metrics");
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("text/plain");
    expect(r.body).toContain('cinebridge_http_requisicoes_total{metodo="GET",rota="/ok/:id",status="200"} 2');
    expect(r.body).toContain('cinebridge_http_erros_total{metodo="GET",rota="nao_encontrada",status="404"} 1');
    expect(r.body).toMatch(/cinebridge_http_duracao_segundos_bucket\{[^}]*rota="\/ok\/:id"/);
    expect(r.body).toContain("cinebridge_http_resposta_bytes_count");
    expect(r.body).toContain("nodejs_heap_size_used_bytes");
    expect(r.body).not.toContain('rota="/metrics"');
    await app.close();
  });

  it("registra o tamanho do corpo das requisições", async () => {
    const app = fastify();
    registrarMetricas(app);
    app.post("/eco", async (req) => req.body);
    await app.inject({ method: "POST", url: "/eco", payload: { a: "x".repeat(200) } });
    expect(await registro.getSingleMetricAsString("cinebridge_http_requisicao_bytes")).toMatch(/rota="\/eco"/);
    await app.close();
  });

  it("coletarMetricasPadrao é idempotente", () => {
    expect(() => { coletarMetricasPadrao(); coletarMetricasPadrao(); }).not.toThrow();
  });
});

describe("propagação do trace pelo RabbitMQ", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("injeta o traceparent nos cabeçalhos e o consumidor continua o MESMO trace", async () => {
    let cabecalhos: Record<string, unknown> = {};
    let traceIdNoConsumo = "";
    await comSpanDePublicacao("fila-x", async () => { cabecalhos = injetarContexto({ outro: "valor" }); });
    expect(cabecalhos.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);
    expect(cabecalhos.outro).toBe("valor");

    await instrumentarConsumo("fila-x", cabecalhos, async () => { traceIdNoConsumo = trace.getSpanContext(context.active())!.traceId; });
    const spans = exportador.getFinishedSpans();
    const publicacao = spans.find((s) => s.name === "fila-x publish")!;
    const consumo = spans.find((s) => s.name === "fila-x process")!;
    expect(traceIdNoConsumo).toBe(publicacao.spanContext().traceId);
    expect(consumo.spanContext().traceId).toBe(publicacao.spanContext().traceId);
    expect(consumo.parentSpanId).toBe(publicacao.spanContext().spanId);
    expect(consumo.attributes["messaging.system"]).toBe("rabbitmq");
  });

  it("mede mensagens processadas e marca erro no span", async () => {
    await expect(instrumentarConsumo("fila-y", undefined, async () => { throw new Error("falhou"); })).rejects.toThrow("falhou");
    await instrumentarConsumo("fila-y", {}, async () => 1);
    const metrica = await mensagensProcessadas.get();
    expect(metrica.values.find((v) => v.labels.fila === "fila-y" && v.labels.resultado === "erro")?.value).toBe(1);
    expect(metrica.values.find((v) => v.labels.fila === "fila-y" && v.labels.resultado === "ok")?.value).toBe(1);
    expect(exportador.getFinishedSpans().find((s) => s.name === "fila-y process")!.status.code).toBe(2);
  });

  it("span de RPC e de publicação registram falhas e repropagam o erro", async () => {
    await expect(comSpanDeRpc("rpc-z", async () => { throw new Error("timeout"); })).rejects.toThrow("timeout");
    await expect(comSpanDePublicacao("pub-z", async () => { throw new Error("nack"); })).rejects.toThrow("nack");
    const spans = exportador.getFinishedSpans();
    expect(spans.find((s) => s.name === "rpc-z rpc")!.status.code).toBe(2);
    expect(spans.find((s) => s.name === "pub-z publish")!.status.code).toBe(2);
  });

  it("mensagem sem cabeçalho de trace inicia um trace novo", async () => {
    expect(trace.getSpanContext(extrairContexto(undefined))).toBeUndefined();
    await instrumentarConsumo("fila-w", undefined, async () => undefined);
    expect(exportador.getFinishedSpans().find((s) => s.name === "fila-w process")!.parentSpanId).toBeUndefined();
  });
});

describe("amostragem dinâmica de traces", () => {
  const ctxVazio = context.active();
  const idComFim = (hex: string) => "0".repeat(24) + hex;

  it("taxa 1 amostra tudo; taxa 0 não amostra nada; valores inválidos são limitados", () => {
    const a = new AmostradorDinamico(1);
    expect(a.shouldSample(ctxVazio, idComFim("ffffffff")).decision).toBe(2);
    a.definir(0);
    expect(a.shouldSample(ctxVazio, idComFim("00000000")).decision).toBe(0);
    a.definir(7);
    expect(a.valor).toBe(1);
    a.definir(NaN);
    expect(a.valor).toBe(1);
    expect(a.toString()).toContain("AmostradorDinamico");
  });

  it("taxa intermediária decide pelo trace id (determinístico)", () => {
    const a = new AmostradorDinamico(0.5);
    expect(a.shouldSample(ctxVazio, idComFim("10000000")).decision).toBe(2);
    expect(a.shouldSample(ctxVazio, idComFim("f0000000")).decision).toBe(0);
  });

  it("segue a decisão do serviço de origem quando há contexto pai", () => {
    const a = new AmostradorDinamico(0);
    const pai = trace.setSpanContext(ctxVazio, { traceId: "a".repeat(32), spanId: "b".repeat(16), traceFlags: 1 });
    expect(a.shouldSample(pai, "a".repeat(32)).decision).toBe(2);
    const naoAmostrado = trace.setSpanContext(ctxVazio, { traceId: "a".repeat(32), spanId: "b".repeat(16), traceFlags: 0 });
    expect(new AmostradorDinamico(1).shouldSample(naoAmostrado, "a".repeat(32)).decision).toBe(0);
  });

  it("OTEL_TRACES_ENABLED=false não liga o SDK", async () => {
    process.env.OTEL_TRACES_ENABLED = "false";
    expect(() => iniciarTracing("teste")).not.toThrow();
    await desligarTracing();
    delete process.env.OTEL_TRACES_ENABLED;
  });
});

describe("configuração remota", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("despacha pelo tipo e ignora lixo ou tipos sem tratador", async () => {
    const cache = jest.fn();
    expect(await processarMensagemConfiguracao({ tipo: "cache", ttlMs: 5 }, { cache })).toBe(true);
    expect(cache).toHaveBeenCalledWith({ tipo: "cache", ttlMs: 5 });
    expect(await processarMensagemConfiguracao({ tipo: "estrategia", estrategia: null }, { cache })).toBe(false);
    expect(await processarMensagemConfiguracao(null, { cache })).toBe(false);
    expect(await processarMensagemConfiguracao("texto", { cache })).toBe(false);
  });

  it("cada instância cria a sua fila exclusiva ligada ao exchange fanout e aplica a amostragem", async () => {
    const chamadas: Record<string, any> = {};
    let consumidor: (m: any) => Promise<void> = async () => {};
    const canal = {
      assertExchange: async (...a: any[]) => { chamadas.exchange = a; },
      assertQueue: async (...a: any[]) => { chamadas.fila = a; },
      bindQueue: async (...a: any[]) => { chamadas.bind = a; },
      consume: async (_f: string, fn: any) => { consumidor = fn; },
    };
    await iniciarConfiguracaoRemota({ novoCanal: async () => canal } as any, "svc-x");
    expect(chamadas.exchange).toEqual([EXCHANGE_CONFIGURACAO, "fanout", { durable: true }]);
    expect(chamadas.fila[0]).toMatch(/^configuracao\.svc-x\.[0-9a-f]{8}$/);
    expect(chamadas.fila[1]).toMatchObject({ exclusive: true, autoDelete: true });
    expect(chamadas.bind).toEqual([chamadas.fila[0], EXCHANGE_CONFIGURACAO, ""]);

    await consumidor({ content: Buffer.from(JSON.stringify({ tipo: "amostragem", razao: 0.25, motivo: "teste" })) });
    expect(amostrador.valor).toBe(0.25);
    await consumidor({ content: Buffer.from("isto não é json") }); // não derruba o consumidor
    await consumidor(null);
    amostrador.definir(1);
  });
});
