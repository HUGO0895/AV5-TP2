import pino from "pino";
import { context, trace } from "@opentelemetry/api";

/** Nome deste serviço nos logs, nas métricas e no Jaeger (definido em SERVICE_NAME no .env). */
export const SERVICO = process.env.SERVICE_NAME ?? "cinebridge-profissionais";

/**
 * Destino do pino: escreve cada linha JSON com console.log, ou seja, na saída padrão do container.
 * É daí que o coletor de logs (Grafana Alloy) lê e envia para o Loki.
 */
const destino = {
  write(linha: string): void {
    console.log(linha.endsWith("\n") ? linha.slice(0, -1) : linha);
  },
};

/** Identificador de correlação = trace id da requisição/mensagem em andamento (o mesmo que aparece no Jaeger). */
function correlacaoAtual(): Record<string, string> {
  const ctx = trace.getSpanContext(context.active());
  if (!ctx || !trace.isSpanContextValid(ctx)) return {};
  return { correlationId: ctx.traceId, traceId: ctx.traceId, spanId: ctx.spanId };
}

/**
 * Log estruturado em JSON (uma linha por evento) com os campos:
 * timestamp, nivel, servico, correlationId/traceId, mensagem + metadados do evento.
 */
export const logger = pino(
  {
    level: process.env.LOG_LEVEL ?? "info",
    base: { servico: SERVICO },
    messageKey: "mensagem",
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: { level: (nivel) => ({ nivel }) },
    mixin: correlacaoAtual,
  },
  destino
);

/** Atalho usado em todo o código: `evento` é o nome do fato (também vai como mensagem legível). */
export function logEstruturado(nivel: "info" | "warn" | "error", evento: string, dados: Record<string, unknown> = {}): void {
  logger[nivel]({ evento, ...dados }, evento);
}
