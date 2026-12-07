import fastify, { FastifyInstance, FastifyServerOptions } from "fastify";
import Auditoria from "./auditoria";
import { registrarSaude, VerificacaoSaude } from "./infra/saude";
import { logger } from "./logger";
import { registrarMetricas } from "./observabilidade/metricas";

export function construirServidor(auditoria: Auditoria, estado: () => unknown, verificacoes: VerificacaoSaude[] = [], opcoes: FastifyServerOptions = { loggerInstance: logger }): FastifyInstance {
  const app = fastify(opcoes);
  registrarMetricas(app);
  registrarSaude(app, "cinebridge-governanca", verificacoes);
  app.get<{ Querystring: { limite?: number } }>(
    "/auditoria",
    { schema: { querystring: { type: "object", properties: { limite: { type: "integer", minimum: 1, maximum: 200, default: 50 } } } } },
    async (req) => auditoria.recentes(req.query.limite ?? 50)
  );
  app.get("/estado", async () => estado());
  return app;
}
