import type { Options } from "amqplib";
import ConexaoRabbit from "./Conexao";
import { declararFila } from "./filas";
import { comSpanDePublicacao, injetarContexto } from "../observabilidade/amqp";

/** Publica mensagens JSON em filas duráveis, com mensagem persistente e confirmação do broker. */
export default class PublicadorFila {
  private declaradas = new Set<string>();

  constructor(private conexao: ConexaoRabbit) {}

  async publicar(fila: string, mensagem: unknown, opcoes: Options.Publish = {}): Promise<void> {
    const canal = await this.conexao.canalPublicacao();
    if (!this.declaradas.has(fila)) {
      await declararFila(canal, fila);
      this.declaradas.add(fila);
    }
    await comSpanDePublicacao(fila, () => this.enviar(fila, mensagem, { persistent: true, ...opcoes }));
  }

  /** Resposta para a fila de retorno de um RPC (a fila é temporária e criada pelo chamador; não é declarada aqui). */
  async responder(filaRetorno: string, correlationId: string, mensagem: unknown): Promise<void> {
    await this.enviar(filaRetorno, mensagem, { correlationId, persistent: false });
  }

  private async enviar(fila: string, mensagem: unknown, opcoes: Options.Publish): Promise<void> {
    const canal = await this.conexao.canalPublicacao();
    const corpo = Buffer.from(JSON.stringify(mensagem));
    await new Promise<void>((resolve, reject) => {
      // O cabeçalho "traceparent" leva o trace para o serviço que consumir a mensagem.
      canal.sendToQueue(fila, corpo, { contentType: "application/json", ...opcoes, headers: injetarContexto(opcoes.headers) }, (erro) =>
        erro ? reject(erro) : resolve()
      );
    });
  }
}
