import { isSpanContextValid, trace, TraceFlags } from "@opentelemetry/api";
import type { Context } from "@opentelemetry/api";
import type { Sampler, SamplingResult } from "@opentelemetry/sdk-trace-base";

/**
 * Amostrador cuja taxa pode ser alterada em tempo de execução (a governança reduz a taxa quando o
 * volume de rastreamentos cresce demais). Respeita a decisão já tomada pelo serviço que originou o trace.
 */
export class AmostradorDinamico implements Sampler {
  private razao: number;

  constructor(razaoInicial = 1) {
    this.razao = AmostradorDinamico.limitar(razaoInicial);
  }

  private static limitar(razao: number): number {
    return Number.isFinite(razao) ? Math.min(1, Math.max(0, razao)) : 1;
  }

  definir(razao: number): void {
    this.razao = AmostradorDinamico.limitar(razao);
  }

  get valor(): number {
    return this.razao;
  }

  shouldSample(contexto: Context, traceId: string): SamplingResult {
    const pai = trace.getSpanContext(contexto);
    if (pai && isSpanContextValid(pai)) {
      // 2 = RECORD_AND_SAMPLED, 0 = NOT_RECORD
      return { decision: pai.traceFlags & TraceFlags.SAMPLED ? 2 : 0 };
    }
    const sorteio = parseInt(traceId.slice(-8), 16) / 0xffffffff;
    return { decision: this.razao >= 1 || sorteio < this.razao ? 2 : 0 };
  }

  toString(): string {
    return `AmostradorDinamico{${this.razao}}`;
  }
}

export const amostrador = new AmostradorDinamico(Number(process.env.OTEL_AMOSTRAGEM ?? 1));

let sdk: { shutdown(): Promise<void> } | undefined;

/**
 * Liga o OpenTelemetry: instrumenta o HTTP (spans de entrada/saída, propagação do `traceparent`) e exporta
 * os spans por OTLP/HTTP para o Jaeger. Precisa rodar ANTES de qualquer outro import (veja ./tracing-init).
 * OTEL_TRACES_ENABLED=false desliga.
 */
export function iniciarTracing(servico: string): void {
  if (process.env.OTEL_TRACES_ENABLED === "false" || sdk) return;
  /* eslint-disable @typescript-eslint/no-require-imports -- carregamento tardio: os testes unitários não precisam do SDK */
  const { NodeSDK } = require("@opentelemetry/sdk-node");
  const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-http");
  const { HttpInstrumentation } = require("@opentelemetry/instrumentation-http");
  /* eslint-enable */
  const endpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://jaeger:4318").replace(/\/$/, "");
  const ignorar = ["/metrics", "/health", "/saude"];
  const iniciado = new NodeSDK({
    serviceName: servico,
    traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
    sampler: amostrador,
    instrumentations: [new HttpInstrumentation({ ignoreIncomingRequestHook: (req: { url?: string }) => ignorar.some((p) => req.url?.startsWith(p)) })],
  });
  iniciado.start();
  sdk = iniciado;
}

/** Descarrega os spans pendentes antes de o processo encerrar. */
export async function desligarTracing(): Promise<void> {
  try {
    await sdk?.shutdown();
  } catch {
    /* melhor esforço */
  }
}
