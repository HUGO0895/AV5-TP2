import type { Channel } from "amqplib";

/** Fila que este serviço atende (contrato com a cinebridge-api). */
export const FILAS = { CONSULTA_PROFISSIONAIS: "consulta-profissionais" } as const;

/** Declara a fila como DURÁVEL (os argumentos precisam ser iguais aos de quem publica nela). */
export async function declararFila(canal: Channel, nome: string): Promise<void> {
  await canal.assertQueue(nome, { durable: true });
}
