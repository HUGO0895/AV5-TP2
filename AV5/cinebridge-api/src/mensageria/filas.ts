import type { Channel, Options } from "amqplib";

/** Filas que a cinebridge-api usa (contrato com os outros serviços). */
export const FILAS = {
  /** RPC: api -> cinebridge-profissionais */
  CONSULTA_PROFISSIONAIS: "consulta-profissionais",
  /** RPC: api -> cinebridge-projetos */
  CONSULTA_PROJETOS: "consulta-projetos",
  /** Evento: api -> cinebridge-notificacoes */
  EVENTOS_RECOMENDACAO: "eventos-recomendacao",
} as const;

export const SUFIXO_DLQ = ".dlq";

/** Os argumentos da fila de evento precisam ser idênticos aos de quem a consome (notificações), senão o RabbitMQ recusa a redeclaração. */
export function opcoesDaFila(nome: string): Options.AssertQueue {
  if (nome === FILAS.EVENTOS_RECOMENDACAO) {
    return { durable: true, arguments: { "x-dead-letter-exchange": "", "x-dead-letter-routing-key": nome + SUFIXO_DLQ } };
  }
  return { durable: true };
}

export async function declararFila(canal: Channel, nome: string): Promise<void> {
  if (nome === FILAS.EVENTOS_RECOMENDACAO) await canal.assertQueue(nome + SUFIXO_DLQ, { durable: true });
  await canal.assertQueue(nome, opcoesDaFila(nome));
}
