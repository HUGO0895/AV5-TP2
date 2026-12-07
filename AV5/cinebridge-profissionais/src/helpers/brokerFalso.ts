import type ConexaoRabbit from "../mensageria/Conexao";

/** Broker em memória que imita o necessário do amqplib (filas, consumidores, ack/nack, replyTo). */
interface Mensagem { content: Buffer; properties: Record<string, any> }
interface FilaFalsa { opcoes?: any; pendentes: Mensagem[]; consumidores: Array<{ tag: string; fn: (m: Mensagem | null) => unknown }> }

export class BrokerFalso {
  filas = new Map<string, FilaFalsa>();
  acks: Mensagem[] = [];
  nacks: Array<{ msg: Mensagem; requeue: boolean }> = [];
  declaracoes: string[] = [];
  private seq = 0;

  fila(nome: string): FilaFalsa {
    if (!this.filas.has(nome)) this.filas.set(nome, { pendentes: [], consumidores: [] });
    return this.filas.get(nome)!;
  }

  entregar(nome: string, msg: Mensagem): void {
    const f = this.filas.get(nome);
    if (!f) return; // fila inexistente: o broker descarta (como o RabbitMQ sem "mandatory")
    f.pendentes.push(msg);
    setImmediate(() => this.drenar(nome));
  }

  drenar(nome: string): void {
    const f = this.filas.get(nome);
    if (!f || f.consumidores.length === 0) return;
    while (f.pendentes.length) void f.consumidores[0].fn(f.pendentes.shift()!);
  }

  canal() {
    const b = this;
    return {
      async assertQueue(nome: string, opcoes?: any) { b.declaracoes.push(nome); b.fila(nome).opcoes = opcoes; return { queue: nome }; },
      async prefetch() {},
      async consume(nome: string, fn: (m: Mensagem | null) => unknown) {
        const tag = `tag-${++b.seq}`;
        b.fila(nome).consumidores.push({ tag, fn });
        setImmediate(() => b.drenar(nome));
        return { consumerTag: tag };
      },
      async cancel(tag: string) { for (const f of b.filas.values()) f.consumidores = f.consumidores.filter((c) => c.tag !== tag); },
      async deleteQueue(nome: string) { b.filas.delete(nome); },
      ack(m: Mensagem) { b.acks.push(m); },
      nack(m: Mensagem, _todos: boolean, requeue: boolean) { b.nacks.push({ msg: m, requeue }); },
      sendToQueue(nome: string, content: Buffer, opcoes: any, cb?: (e: Error | null) => void) {
        b.entregar(nome, { content, properties: { ...opcoes } });
        cb?.(null);
        return true;
      },
    };
  }

  conexao(): ConexaoRabbit {
    const canal = this.canal();
    return { conectada: true, novoCanal: async () => canal, canalPublicacao: async () => canal } as unknown as ConexaoRabbit;
  }
}

export const aguardarTick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
