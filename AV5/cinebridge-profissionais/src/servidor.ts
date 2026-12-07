import fastify, { FastifyInstance, FastifyServerOptions } from "fastify";
import { ErroDominio } from "./erros";
import { registrarSaude, VerificacaoSaude } from "./infra/saude";
import { logger } from "./logger";
import { registrarMetricas } from "./observabilidade/metricas";
import ServicoProfissionais from "./ServicoProfissionais";

const novoProfissional = {
  body: {
    type: "object",
    required: ["nome", "disponibilidadeInicio", "disponibilidadeFinal", "precoMedio", "competencias"],
    properties: {
      nome: { type: "string", minLength: 1 },
      disponibilidadeInicio: { type: "string", format: "date-time" },
      disponibilidadeFinal: { type: "string", format: "date-time" },
      precoMedio: { type: "integer", exclusiveMinimum: 0 },
      competencias: {
        type: "array",
        minItems: 1,
        items: { type: "object", required: ["nome", "nivel"], properties: { nome: { type: "string", minLength: 1 }, nivel: { type: "integer", minimum: 1, maximum: 5 } } },
      },
    },
  },
};

export function construirServidor(servico: ServicoProfissionais, verificacoes: VerificacaoSaude[] = [], opcoes: FastifyServerOptions = { loggerInstance: logger }): FastifyInstance {
  const app = fastify(opcoes);
  registrarMetricas(app);
  registrarSaude(app, "cinebridge-profissionais", verificacoes);

  app.get("/profissionais", async () => servico.consultar());
  app.get<{ Params: { id: string } }>("/profissionais/:id", async (req, reply) => {
    const prof = await servico.buscar(req.params.id);
    return prof ? prof : reply.status(404).send({ status: "error", mensagem: "Profissional não encontrado" });
  });
  app.post("/profissionais", { schema: novoProfissional }, async (req, reply) => reply.status(201).send(await servico.cadastrar(req.body as any)));

  app.setErrorHandler((erro: any, req, reply) => {
    if (erro instanceof ErroDominio) return reply.status(erro.codigoHttp).send({ status: "error", mensagem: erro.message });
    if (erro.validation) return reply.status(400).send({ status: "error", mensagem: erro.message });
    req.log.error(erro);
    return reply.status(500).send({ status: "error", mensagem: "Erro interno" });
  });
  return app;
}
