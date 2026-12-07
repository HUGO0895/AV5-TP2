import { FastifyInstance } from "fastify";
import { logEstruturado } from "../logger";
import { desligarTracing } from "../observabilidade/tracing";

/** Encerramento limpo: o Docker envia SIGTERM em `docker compose down/stop`. */
export function encerrarAoReceberSinal(app: FastifyInstance, ...recursos: Array<() => Promise<unknown>>): void {
  const encerrar = async (sinal: string) => {
    logEstruturado("info", "encerrando", { sinal });
    try {
      await app.close();
      for (const fechar of recursos) await fechar();
      await desligarTracing();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGTERM", () => void encerrar("SIGTERM"));
  process.on("SIGINT", () => void encerrar("SIGINT"));
}

export function falharNaPartida(servico: string, erro: unknown): never {
  logEstruturado("error", "falha_na_partida", { servico, erro: String(erro) });
  process.exit(1);
}
