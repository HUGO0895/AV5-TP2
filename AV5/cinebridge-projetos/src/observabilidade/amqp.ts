import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import type { Context, Span } from "@opentelemetry/api";
import { mensagemDuracao, mensagensProcessadas } from "./metricas";

const tracer = () => trace.getTracer("cinebridge");

function marcarErro(span: Span, erro: unknown): void {
  span.recordException(erro instanceof Error ? erro : new Error(String(erro)));
  span.setStatus({ code: SpanStatusCode.ERROR, message: erro instanceof Error ? erro.message : String(erro) });
}

/** Acrescenta aos cabeçalhos da mensagem o `traceparent` do contexto atual (propagação do trace pelo RabbitMQ). */
export function injetarContexto(headers: Record<string, unknown> = {}): Record<string, unknown> {
  const saida: Record<string, unknown> = { ...headers };
  propagation.inject(context.active(), saida);
  return saida;
}

/** Reconstrói o contexto de trace a partir dos cabeçalhos de uma mensagem recebida. */
export function extrairContexto(headers?: Record<string, unknown>): Context {
  return propagation.extract(ROOT_CONTEXT, headers ?? {});
}

/** Cria o span de quem envia a mensagem (PRODUCER); dentro de `fn` o contexto ativo já é o dele. */
export async function comSpanDePublicacao<T>(fila: string, fn: () => Promise<T>): Promise<T> {
  const span = tracer().startSpan(`${fila} publish`, {
    kind: SpanKind.PRODUCER,
    attributes: { "messaging.system": "rabbitmq", "messaging.destination.name": fila, "messaging.operation": "publish" },
  });
  try {
    return await context.with(trace.setSpan(context.active(), span), fn);
  } catch (erro) {
    marcarErro(span, erro);
    throw erro;
  } finally {
    span.end();
  }
}

/** Span de uma chamada RPC inteira, do lado de quem pergunta (CLIENT). */
export async function comSpanDeRpc<T>(fila: string, fn: () => Promise<T>): Promise<T> {
  const span = tracer().startSpan(`${fila} rpc`, {
    kind: SpanKind.CLIENT,
    attributes: { "messaging.system": "rabbitmq", "messaging.destination.name": fila, "rpc.system": "rabbitmq" },
  });
  try {
    return await context.with(trace.setSpan(context.active(), span), fn);
  } catch (erro) {
    marcarErro(span, erro);
    throw erro;
  } finally {
    span.end();
  }
}

/**
 * Processa uma mensagem recebida: continua o trace de quem a enviou (CONSUMER), executa `fn` dentro
 * desse contexto (os logs passam a trazer o mesmo traceId) e registra contagem/duração nas métricas.
 */
export async function instrumentarConsumo<T>(fila: string, headers: Record<string, unknown> | undefined, fn: () => Promise<T>): Promise<T> {
  const pai = extrairContexto(headers);
  const span = tracer().startSpan(
    `${fila} process`,
    { kind: SpanKind.CONSUMER, attributes: { "messaging.system": "rabbitmq", "messaging.destination.name": fila, "messaging.operation": "process" } },
    pai
  );
  const inicio = process.hrtime.bigint();
  let resultado = "ok";
  try {
    return await context.with(trace.setSpan(pai, span), fn);
  } catch (erro) {
    resultado = "erro";
    marcarErro(span, erro);
    throw erro;
  } finally {
    span.end();
    mensagensProcessadas.inc({ fila, resultado });
    mensagemDuracao.observe({ fila }, Number(process.hrtime.bigint() - inicio) / 1e9);
  }
}
