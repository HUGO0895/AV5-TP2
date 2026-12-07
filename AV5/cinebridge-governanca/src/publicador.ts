import type ConexaoRabbit from "./mensageria/Conexao";
import { comSpanDePublicacao, injetarContexto } from "./observabilidade/amqp";
import { EXCHANGE_CONFIGURACAO, MensagemConfiguracao } from "./observabilidade/configuracaoRemota";

/** Porta de saída das ordens de configuração (RabbitMQ em produção, dublê nos testes). */
export interface PublicaConfiguracao {
  publicar(mensagem: MensagemConfiguracao): Promise<void>;
}

/** Publica no exchange fanout "cinebridge.configuracao": cada instância dos serviços tem a sua fila ligada a ele. */
export class PublicadorConfiguracao implements PublicaConfiguracao {
  private pronto?: Promise<void>;

  constructor(private conexao: ConexaoRabbit) {}

  async publicar(mensagem: MensagemConfiguracao): Promise<void> {
    const canal = await this.conexao.canalPublicacao();
    this.pronto ??= canal.assertExchange(EXCHANGE_CONFIGURACAO, "fanout", { durable: true }).then(() => undefined);
    await this.pronto;
    const completa = { ...mensagem, origem: "cinebridge-governanca", emitidoEm: new Date().toISOString() };
    await comSpanDePublicacao(EXCHANGE_CONFIGURACAO, async () => {
      canal.publish(EXCHANGE_CONFIGURACAO, "", Buffer.from(JSON.stringify(completa)), { contentType: "application/json", persistent: false, headers: injetarContexto() });
      await canal.waitForConfirms();
    });
  }
}
