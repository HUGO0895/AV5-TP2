import fastify, { FastifyInstance, FastifyServerOptions } from "fastify";
import { ErroDominio } from "./erros";
import { registrarSaude, VerificacaoSaude } from "./infra/saude";
import { logger } from "./logger";
import { registrarMetricas } from "./observabilidade/metricas";
import { GENEROS, TIPOS_PROJETO } from "./enums";
import ServicoProjetos from "./ServicoProjetos";

const propriedades = {
  genero: { type: "string", enum: [...GENEROS] },
  tipo: { type: "string", enum: [...TIPOS_PROJETO] },
  duracaoMin: { type: "number", exclusiveMinimum: 0 },
  orcamento: { type: "integer", exclusiveMinimum: 0 },
  prazo: { type: "string", format: "date-time" },
  estrategia: { type: "string" },
  competencias: { type: "object" },
  pesos: { type: "object" },
  detalhes: { type: "object" },
};
const criacao = { body: { type: "object", required: ["id", "genero", "tipo", "duracaoMin", "orcamento", "prazo"], properties: { id: { type: "integer", minimum: 1 }, ...propriedades } } };
const atualizacao = { body: { type: "object", minProperties: 1, properties: propriedades } };

export function construirServidor(servico: ServicoProjetos, verificacoes: VerificacaoSaude[] = [], opcoes: FastifyServerOptions = { loggerInstance: logger }): FastifyInstance {
  const app = fastify(opcoes);
  registrarMetricas(app);
  registrarSaude(app, "cinebridge-projetos", verificacoes);

  const naoEncontrado = (reply: any) => reply.status(404).send({ status: "error", mensagem: "Projeto não encontrado" });
  app.get("/projetos", async () => servico.listar());
  app.get<{ Params: { id: number } }>("/projetos/:id", { schema: { params: { type: "object", properties: { id: { type: "integer" } } } } }, async (req, reply) => (await servico.buscar(req.params.id)) ?? naoEncontrado(reply));
  app.post("/projetos", { schema: criacao }, async (req, reply) => reply.status(201).send(await servico.criar(req.body as any)));
  app.put<{ Params: { id: number } }>("/projetos/:id", { schema: { ...atualizacao, params: { type: "object", properties: { id: { type: "integer" } } } } }, async (req) => servico.atualizar(req.params.id, req.body as any));
  app.post<{ Params: { id: number } }>("/projetos/:id/finalizar", { schema: { params: { type: "object", properties: { id: { type: "integer" } } } } }, async (req) => servico.finalizar(req.params.id));

  app.setErrorHandler((erro: any, req, reply) => {
    if (erro instanceof ErroDominio) return reply.status(erro.codigoHttp).send({ status: "error", mensagem: erro.message });
    if (erro.validation) return reply.status(400).send({ status: "error", mensagem: erro.message });
    req.log.error(erro);
    return reply.status(500).send({ status: "error", mensagem: "Erro interno" });
  });
  return app;
}
