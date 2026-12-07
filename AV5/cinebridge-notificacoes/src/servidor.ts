import fastify, { FastifyInstance, FastifyServerOptions } from "fastify";
import { registrarSaude, VerificacaoSaude } from "./infra/saude";
import { logger } from "./logger";
import { registrarMetricas } from "./observabilidade/metricas";
import { RepositorioNotificacoes } from "./Observadores";

export function construirServidor(repo: RepositorioNotificacoes, verificacoes: VerificacaoSaude[] = [], opcoes: FastifyServerOptions = { loggerInstance: logger }): FastifyInstance {
  const app = fastify(opcoes);
  registrarMetricas(app);
  registrarSaude(app, "cinebridge-notificacoes", verificacoes);

  app.get<{ Querystring: { limite?: number } }>(
    "/notificacoes",
    { schema: { querystring: { type: "object", properties: { limite: { type: "integer", minimum: 1, maximum: 200, default: 50 } } } } },
    async (req) => repo.find({ order: { id: "DESC" }, take: req.query.limite ?? 50 })
  );

  app.setErrorHandler((erro: any, req, reply) => {
    if (erro.validation) return reply.status(400).send({ status: "error", mensagem: erro.message });
    req.log.error(erro);
    return reply.status(500).send({ status: "error", mensagem: "Erro interno" });
  });
  return app;
}
