import amqp from "amqplib";
import type { Channel, ConfirmChannel } from "amqplib";
import { logEstruturado } from "../logger";

type ConexaoAmqp = Awaited<ReturnType<typeof amqp.connect>>;

export interface OpcoesConexao {
  url: string;
  /** Quantas vezes tentar conectar antes de desistir (o broker pode estar subindo). */
  tentativas?: number;
  esperaMs?: number;
  /** Chamado se a conexão cair depois de estabelecida (o serviço costuma encerrar e deixar o Docker reiniciar). */
  aoPerder?: (erro?: Error) => void;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Mascara a senha ao registrar a URL em log. */
const semSenha = (url: string) => url.replace(/\/\/([^:/]+):[^@]*@/, "//$1:***@");

/** Conexão única com o RabbitMQ, com retry na partida e canal de publicação com confirmação de entrega. */
export default class ConexaoRabbit {
  private conexao?: ConexaoAmqp;
  private canalConfirmacao?: Promise<ConfirmChannel>;
  private ativa = false;
  private fechando = false;

  constructor(private opcoes: OpcoesConexao) {}

  get conectada(): boolean {
    return this.ativa;
  }

  async conectar(): Promise<void> {
    const max = this.opcoes.tentativas ?? 30;
    const espera = this.opcoes.esperaMs ?? 2000;
    let ultimo: unknown;
    for (let i = 1; i <= max; i++) {
      try {
        const conexao = await amqp.connect(this.opcoes.url);
        conexao.on("error", (e: Error) => logEstruturado("error", "rabbitmq_erro", { erro: String(e) }));
        conexao.on("close", (e?: Error) => {
          this.ativa = false;
          if (this.fechando) return;
          logEstruturado("error", "rabbitmq_conexao_perdida", { erro: String(e ?? "") });
          this.opcoes.aoPerder?.(e);
        });
        this.conexao = conexao;
        this.ativa = true;
        logEstruturado("info", "rabbitmq_conectado", { url: semSenha(this.opcoes.url) });
        return;
      } catch (erro) {
        ultimo = erro;
        logEstruturado("warn", "rabbitmq_aguardando", { tentativa: i, de: max, erro: String(erro) });
        if (i < max) await dormir(espera);
      }
    }
    throw new Error(`Não foi possível conectar ao RabbitMQ (${semSenha(this.opcoes.url)}): ${String(ultimo)}`);
  }

  /** Canal com confirmação (publisher confirms): a promessa só resolve quando o broker aceitou a mensagem. */
  canalPublicacao(): Promise<ConfirmChannel> {
    if (!this.conexao) throw new Error("RabbitMQ não conectado");
    this.canalConfirmacao ??= this.conexao.createConfirmChannel();
    return this.canalConfirmacao;
  }

  async novoCanal(): Promise<Channel> {
    if (!this.conexao) throw new Error("RabbitMQ não conectado");
    return this.conexao.createChannel();
  }

  async fechar(): Promise<void> {
    this.fechando = true;
    this.ativa = false;
    try {
      await this.conexao?.close();
    } catch {
      /* já fechada */
    }
  }
}
