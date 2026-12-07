import client from "prom-client";
import type { FastifyInstance, FastifyRequest } from "fastify";

/**
 * Registro de métricas deste serviço. O Prometheus lê tudo em GET /metrics.
 * O rótulo `servico` é acrescentado pelo próprio Prometheus (relabel), então não é repetido aqui.
 */
export const registro = new client.Registry();

let padraoColetado = false;
/** Métricas padrão do Node (memória heap, CPU do processo, event loop, GC). Idempotente. */
export function coletarMetricasPadrao(): void {
  if (padraoColetado) return;
  padraoColetado = true;
  client.collectDefaultMetrics({ register: registro });
}

export const BUCKETS_LATENCIA = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 2.5, 5, 10];
const BUCKETS_BYTES = [100, 500, 1_000, 5_000, 10_000, 50_000, 100_000, 500_000, 1_000_000];

export const httpRequisicoes = new client.Counter({
  name: "cinebridge_http_requisicoes_total",
  help: "Requisições HTTP recebidas",
  labelNames: ["metodo", "rota", "status"],
  registers: [registro],
});
export const httpDuracao = new client.Histogram({
  name: "cinebridge_http_duracao_segundos",
  help: "Tempo de resposta HTTP por rota",
  labelNames: ["metodo", "rota", "status"],
  buckets: BUCKETS_LATENCIA,
  registers: [registro],
});
export const httpErros = new client.Counter({
  name: "cinebridge_http_erros_total",
  help: "Respostas HTTP com status 4xx/5xx",
  labelNames: ["metodo", "rota", "status"],
  registers: [registro],
});
export const httpTamanhoRequisicao = new client.Histogram({
  name: "cinebridge_http_requisicao_bytes",
  help: "Tamanho do corpo das requisições (Content-Length)",
  labelNames: ["rota"],
  buckets: BUCKETS_BYTES,
  registers: [registro],
});
export const httpTamanhoResposta = new client.Histogram({
  name: "cinebridge_http_resposta_bytes",
  help: "Tamanho do corpo das respostas (Content-Length)",
  labelNames: ["rota"],
  buckets: BUCKETS_BYTES,
  registers: [registro],
});

export const mensagensProcessadas = new client.Counter({
  name: "cinebridge_mensagens_total",
  help: "Mensagens do RabbitMQ processadas por este serviço",
  labelNames: ["fila", "resultado"],
  registers: [registro],
});
export const mensagemDuracao = new client.Histogram({
  name: "cinebridge_mensagem_duracao_segundos",
  help: "Tempo de processamento de cada mensagem do RabbitMQ",
  labelNames: ["fila"],
  buckets: BUCKETS_LATENCIA,
  registers: [registro],
});

export const configuracaoRecebida = new client.Counter({
  name: "cinebridge_configuracao_recebida_total",
  help: "Mensagens de configuração dinâmica recebidas da governança",
  labelNames: ["tipo"],
  registers: [registro],
});

type RequisicaoMedida = FastifyRequest & { inicioMetricas?: bigint };

/**
 * Liga as métricas HTTP ao servidor e publica GET /metrics.
 * Deve ser chamada logo depois de criar o Fastify, ANTES de registrar as rotas (os hooks só valem para rotas posteriores).
 */
export function registrarMetricas(app: FastifyInstance): void {
  coletarMetricasPadrao();
  app.addHook("onRequest", async (req) => {
    (req as RequisicaoMedida).inicioMetricas = process.hrtime.bigint();
  });
  app.addHook("onResponse", async (req, reply) => {
    const rota = req.routeOptions?.url ?? "nao_encontrada";
    if (rota === "/metrics") return;
    const status = String(reply.statusCode);
    const rotulos = { metodo: req.method, rota, status };
    const inicio = (req as RequisicaoMedida).inicioMetricas;
    if (inicio !== undefined) httpDuracao.observe(rotulos, Number(process.hrtime.bigint() - inicio) / 1e9);
    httpRequisicoes.inc(rotulos);
    if (reply.statusCode >= 400) httpErros.inc(rotulos);
    const bytesEntrada = Number(req.headers["content-length"] ?? 0);
    if (bytesEntrada > 0) httpTamanhoRequisicao.observe({ rota }, bytesEntrada);
    const bytesSaida = Number(reply.getHeader("content-length") ?? 0);
    if (bytesSaida > 0) httpTamanhoResposta.observe({ rota }, bytesSaida);
  });
  app.get("/metrics", async (_req, reply) => {
    reply.header("Content-Type", registro.contentType);
    return registro.metrics();
  });
}
