import type { ConfirmChannel } from "amqplib";
import ConexaoRabbit from "./Conexao";
import { declararFila } from "./filas";
import { logEstruturado } from "../logger";
import { instrumentarConsumo } from "../observabilidade/amqp";

export interface RespostaRPC<T = unknown> {
  ok: boolean;
  dados?: T;
  erro?: string;
}

function enviar(canal: ConfirmChannel, filaRetorno: string, correlationId: string, resposta: RespostaRPC): Promise<void> {
  return new Promise((resolve, reject) =>
    canal.sendToQueue(filaRetorno, Buffer.from(JSON.stringify(resposta)), { correlationId, contentType: "application/json" }, (erro) => (erro ? reject(erro) : resolve()))
  );
}

/**
 * Lado servidor do RPC: consome a fila (ack manual), executa o manipulador e responde na fila
 * "retorno.<uuid>" informada pelo chamador em `replyTo`. Erros do manipulador voltam como { ok: false }.
 */
export async function responderRPC(conexao: ConexaoRabbit, fila: string, manipulador: (requisicao: any) => Promise<unknown>, prefetch = 10): Promise<void> {
  const canal = await conexao.novoCanal();
  await declararFila(canal, fila);
  await canal.prefetch(prefetch);
  const canalResposta = await conexao.canalPublicacao();

  await canal.consume(fila, async (msg) => {
    if (!msg) return;
    let resposta: RespostaRPC;
    try {
      // O span continua o trace do chamador (cabeçalho "traceparent") e mede cada mensagem.
      const requisicao = JSON.parse(msg.content.toString("utf8"));
      resposta = { ok: true, dados: await instrumentarConsumo(fila, msg.properties.headers, () => manipulador(requisicao)) };
    } catch (erro) {
      resposta = { ok: false, erro: erro instanceof Error ? erro.message : String(erro) };
    }
    try {
      const { replyTo, correlationId } = msg.properties;
      if (replyTo && correlationId) await enviar(canalResposta, replyTo, correlationId, resposta);
      canal.ack(msg);
    } catch (erro) {
      logEstruturado("error", "resposta_nao_enviada", { fila, erro: String(erro) });
      canal.nack(msg, false, false);
    }
  });
  logEstruturado("info", "consumidor_iniciado", { fila });
}
