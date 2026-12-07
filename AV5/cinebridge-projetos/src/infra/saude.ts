import { FastifyInstance } from "fastify";

export interface VerificacaoSaude {
  nome: string;
  verificar: () => Promise<boolean> | boolean;
}

/**
 * GET /health: 200 quando todas as dependências (banco, RabbitMQ) respondem; 503 caso contrário.
 * É o endpoint usado pelo `healthcheck` do docker-compose.
 */
export function registrarSaude(app: FastifyInstance, servico: string, verificacoes: VerificacaoSaude[] = []): void {
  app.get("/health", async (_req, reply) => {
    const dependencias: Record<string, "up" | "down"> = {};
    for (const v of verificacoes) {
      let ok = false;
      try {
        ok = await v.verificar();
      } catch {
        ok = false;
      }
      dependencias[v.nome] = ok ? "up" : "down";
    }
    const saudavel = Object.values(dependencias).every((s) => s === "up");
    return reply.status(saudavel ? 200 : 503).send({ status: saudavel ? "ok" : "degradado", servico, dependencias });
  });
}
