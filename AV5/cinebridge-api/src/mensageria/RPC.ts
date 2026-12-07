import { randomUUID } from "crypto";
import type { Channel } from "amqplib";
import ConexaoRabbit from "./Conexao";
import PublicadorFila from "./PublicadorFila";
import { ErroRemoto, ErroServicoIndisponivel } from "../erros";
import { comSpanDeRpc } from "../observabilidade/amqp";

export interface RespostaRPC<T = unknown> {
  ok: boolean;
  dados?: T;
  erro?: string;
}

/** Contrato mínimo usado pelos adaptadores (facilita trocar por um dublê nos testes). */
export interface ChamadorRPC {
  chamar<T>(fila: string, requisicao: unknown, timeoutMs?: number): Promise<T>;
}

/**
 * Cliente de requisição/resposta sobre filas. Cada chamada cria uma fila de retorno
 * exclusiva e temporária ("retorno.<uuid>"), identificada por um correlationId único.
 */
export class ClienteRPC implements ChamadorRPC {
  private canalRetorno?: Promise<Channel>;

  constructor(private conexao: ConexaoRabbit, private publicador: PublicadorFila, private timeoutPadraoMs = 5000) {}

  async chamar<T>(fila: string, requisicao: unknown, timeoutMs = this.timeoutPadraoMs): Promise<T> {
    return comSpanDeRpc(fila, () => this.executar<T>(fila, requisicao, timeoutMs));
  }

  private async executar<T>(fila: string, requisicao: unknown, timeoutMs: number): Promise<T> {
    const id = randomUUID();
    const filaRetorno = `retorno.${id}`;
    this.canalRetorno ??= this.conexao.novoCanal();
    const canal = await this.canalRetorno;

    await canal.assertQueue(filaRetorno, { exclusive: true, autoDelete: true, durable: false });
    let tag: string | undefined;
    let temporizador: NodeJS.Timeout | undefined;
    try {
      const resposta = new Promise<RespostaRPC<T>>((resolve, reject) => {
        temporizador = setTimeout(
          () => reject(new ErroServicoIndisponivel(`Tempo esgotado aguardando resposta de "${fila}"`)),
          timeoutMs
        );
        canal
          .consume(
            filaRetorno,
            (msg) => {
              if (msg && msg.properties.correlationId === id) resolve(JSON.parse(msg.content.toString("utf8")));
            },
            { noAck: true }
          )
          .then((c) => (tag = c.consumerTag), reject);
      });
      // "expiration": se ninguém responder a tempo, a requisição some da fila em vez de ficar acumulando.
      await this.publicador.publicar(fila, requisicao, { correlationId: id, replyTo: filaRetorno, expiration: String(timeoutMs) });
      const r = await resposta;
      if (!r.ok) throw new ErroRemoto(r.erro ?? `Falha em "${fila}"`);
      return r.dados as T;
    } finally {
      if (temporizador) clearTimeout(temporizador);
      try {
        if (tag) await canal.cancel(tag);
        await canal.deleteQueue(filaRetorno);
      } catch {
        /* a fila é autoDelete; limpeza é só um reforço */
      }
    }
  }
}
