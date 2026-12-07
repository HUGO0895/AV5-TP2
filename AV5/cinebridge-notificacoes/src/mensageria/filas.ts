import type { Channel, Options } from "amqplib";

/** Filas de evento que este serviço consome (publicadas por cinebridge-projetos e cinebridge-api). */
export const FILAS = {
  EVENTOS_PROJETOS: "eventos-projetos",
  EVENTOS_RECOMENDACAO: "eventos-recomendacao",
} as const;

export const SUFIXO_DLQ = ".dlq";

/** Os argumentos precisam ser idênticos aos de quem publica: mensagem que falhar vai para "<fila>.dlq". */
export function opcoesDaFila(nome: string): Options.AssertQueue {
  return { durable: true, arguments: { "x-dead-letter-exchange": "", "x-dead-letter-routing-key": nome + SUFIXO_DLQ } };
}

export async function declararFila(canal: Channel, nome: string): Promise<void> {
  await canal.assertQueue(nome + SUFIXO_DLQ, { durable: true });
  await canal.assertQueue(nome, opcoesDaFila(nome));
}
