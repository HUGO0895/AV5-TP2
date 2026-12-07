import ConexaoRabbit from "./Conexao";
import { declararFila } from "./filas";
import { comSpanDePublicacao, injetarContexto } from "../observabilidade/amqp";
/* Kick */ 
/** Publica mensagens JSON em filas duráveis, com mensagem persistente e confirmação do broker (publisher confirms). */
export default class PublicadorFila {
  private declaradas = new Set<string>();

  constructor(private conexao: ConexaoRabbit) {}

  async publicar(fila: string, mensagem: unknown): Promise<void> {
    await comSpanDePublicacao(fila, () => this.enviar(fila, mensagem));
  }

  private async enviar(fila: string, mensagem: unknown): Promise<void> {
    const canal = await this.conexao.canalPublicacao();
    if (!this.declaradas.has(fila)) {
      await declararFila(canal, fila);
      this.declaradas.add(fila);
    }
    const corpo = Buffer.from(JSON.stringify(mensagem));
    await new Promise<void>((resolve, reject) => {
      canal.sendToQueue(fila, corpo, { persistent: true, contentType: "application/json", headers: injetarContexto() }, (erro) => (erro ? reject(erro) : resolve()));
    });
  }
}
