import fastify, { FastifyInstance, FastifyServerOptions } from "fastify";
import { ErroDominio } from "./erros";
import {
    projetoConvite, projetoRecomendacao, projetoSubstituicao, RecomendacaoController,
} from "./controller/recomendacaoController";
import ServiceRecomendacao from "./servico/ServiceRecomendacao";
import RegistroFabricas from "./Fabricas/RegistroFabricas";
import { registrarSaude, VerificacaoSaude } from "./infra/saude"
import { logger } from "./logger"
import { registrarMetricas } from "./observabilidade/metricas";

export interface ExtrasServidor {
    /** Dependências checadas em GET /health (banco, RabbitMQ...). */
    verificacoesSaude?: VerificacaoSaude[]
    /** Consulta ao histórico persistido (GET /recomendacoes). */
    listarHistorico?: (projetoId?: string) => Promise<unknown[]>
}

/** Monta o servidor HTTP recebendo as dependências (sem banco, testável com app.inject). */
export function construirServidor(service: ServiceRecomendacao, opcoes: FastifyServerOptions = { loggerInstance: logger }, registro: RegistroFabricas = RegistroFabricas.padrao(), extras: ExtrasServidor = {}): FastifyInstance {
    const app = fastify(opcoes)
    registrarMetricas(app)
    const controller = new RecomendacaoController(service, registro)

    app.get('/saude', async () => ({ status: 'ok' }))
    registrarSaude(app, 'cinebridge-api', extras.verificacoesSaude)
    if (extras.listarHistorico) {
        const listar = extras.listarHistorico
        app.get<{ Querystring: { projetoId?: string } }>('/recomendacoes', async (req) => listar(req.query.projetoId))
    }
    app.post('/', { schema: projetoRecomendacao }, controller.recomendar)
    app.post('/equipe/substituir', { schema: projetoSubstituicao }, controller.substituir)
    app.post('/convites/responder', { schema: projetoConvite }, controller.responderConvite)

    app.setErrorHandler((erro: any, request, reply) => {
        if (erro instanceof ErroDominio) {
            return reply.status(erro.codigoHttp).send({ status: 'error', mensagem: erro.message })
        }
        if (erro.validation) {
            return reply.status(400).send({ status: 'error', mensagem: erro.message })
        }
        request.log.error(erro)
        return reply.status(500).send({ status: 'error', mensagem: 'Erro interno' })
    })

    return app
}
