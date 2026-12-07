import { randomUUID } from "crypto";
import { logEstruturado } from "../logger";
import { EventoIntegracao } from "../mensageria/dto";
import { FILAS } from "../mensageria/filas";
import PublicadorFila from "../mensageria/PublicadorFila";
import EventoRecomendacao from "../Observer/EventoRecomendacao";
import { BarramentoEventos } from "../Observer/PublicadorEventos";

/**
 * Implementação RabbitMQ da porta BarramentoEventos (a que o app.ts original dizia ser "trocável por RabbitMQ").
 * Os eventos vão para a fila "eventos-recomendacao", consumida pelo cinebridge-notificacoes.
 */
export default class BarramentoRabbitMQ implements BarramentoEventos {
  private locais = new Map<string, Array<(e: EventoRecomendacao) => void>>();

  constructor(private publicador: PublicadorFila) {}

  publicar(evento: EventoRecomendacao): void {
    const integracao: EventoIntegracao = {
      id: randomUUID(),
      tipo: evento.tipo,
      origem: evento.origem,
      ocorridoEm: new Date().toISOString(),
      dados: {
        projetoId: evento.projetoId,
        statusEquipe: evento.dados.status,
        membros: evento.dados.membrosEquipe.map((m) => ({ papel: m.papel, profissionalId: m.profissional.getId(), nome: m.profissional.nome, confirmado: m.confirmado })),
        detalhes: evento.detalhes,
      },
    };
    // A interface é síncrona (Observer): a publicação segue em segundo plano e falhas só são registradas.
    this.publicador.publicar(FILAS.EVENTOS_RECOMENDACAO, integracao).catch((erro) =>
      logEstruturado("error", "evento_nao_publicado", { tipo: evento.tipo, erro: String(erro) })
    );
    for (const h of [...(this.locais.get(evento.tipo) ?? []), ...(this.locais.get("*") ?? [])]) h(evento);
  }

  /** Assinaturas locais (neste processo). Entre serviços, quem consome é a fila no RabbitMQ. */
  assinar(tipo: string, manipulador: (evento: EventoRecomendacao) => void): void {
    this.locais.set(tipo, [...(this.locais.get(tipo) ?? []), manipulador]);
  }
}
