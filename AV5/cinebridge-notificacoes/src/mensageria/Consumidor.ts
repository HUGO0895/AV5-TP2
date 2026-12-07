import type { ConsumeMessage } from "amqplib";
import ConexaoRabbit from "./Conexao";
import { declararFila } from "./filas";
import { logEstruturado } from "../logger";
import { instrumentarConsumo } from "../observabilidade/amqp";

export type ManipuladorMensagem = (conteudo: any, mensagem: ConsumeMessage) => Promise<void>;

/**
 * Consome uma fila com ack manual: só confirma (ack) depois de processar.
 * Se o processamento falhar, a mensagem é rejeitada sem reenfileirar e segue para a dead-letter queue.
 */
export async function consumirFila(conexao: ConexaoRabbit, fila: string, manipulador: ManipuladorMensagem, prefetch = 10): Promise<void> {
  const canal = await conexao.novoCanal();
  await declararFila(canal, fila);
  await canal.prefetch(prefetch);
  await canal.consume(fila, async (msg) => {
    if (!msg) return;
    try {
      const conteudo = JSON.parse(msg.content.toString("utf8"));
      await instrumentarConsumo(fila, msg.properties.headers, () => manipulador(conteudo, msg));
      canal.ack(msg);
    } catch (erro) {
      logEstruturado("error", "mensagem_rejeitada", { fila, erro: String(erro) });
      canal.nack(msg, false, false);
    }
  });
  logEstruturado("info", "consumidor_iniciado", { fila });
}
