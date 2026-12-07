import type { Channel, Options } from "amqplib";

/** Filas que este serviço usa (contrato com a cinebridge-api e a cinebridge-notificacoes). */
export const FILAS = {
  /** RPC: atendida aqui, chamada pela cinebridge-api */
  CONSULTA_PROJETOS: "consulta-projetos",
  /** Evento: publicado aqui, consumido pela cinebridge-notificacoes */
  EVENTOS_PROJETOS: "eventos-projetos",
} as const;

export const SUFIXO_DLQ = ".dlq";

/** Os argumentos da fila de evento precisam ser idênticos aos de quem a consome (notificações). */
export function opcoesDaFila(nome: string): Options.AssertQueue {
  if (nome === FILAS.EVENTOS_PROJETOS) {
    return { durable: true, arguments: { "x-dead-letter-exchange": "", "x-dead-letter-routing-key": nome + SUFIXO_DLQ } };
  }
  return { durable: true };
}

export async function declararFila(canal: Channel, nome: string): Promise<void> {
  if (nome === FILAS.EVENTOS_PROJETOS) await canal.assertQueue(nome + SUFIXO_DLQ, { durable: true });
  await canal.assertQueue(nome, opcoesDaFila(nome));
}
