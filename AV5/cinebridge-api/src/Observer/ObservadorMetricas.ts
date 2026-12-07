import { convitesRespondidos, equipeFormacao, equipesConfirmadas, recomendacoesGeradas, substituicoesMembro } from "../observabilidade/metricasApi";
import EventoRecomendacao, { TiposEvento } from "./EventoRecomendacao";
import Observador from "./Observador";

/**
 * Observer que transforma os eventos do domínio em métricas: recomendações geradas, convites aceitos/recusados
 * e o tempo que cada equipe leva para ser formada (primeira recomendação até a confirmação de todos os membros).
 */
export default class ObservadorMetricas implements Observador {
  private inicios = new Map<string, number>();

  constructor(private agora: () => number = Date.now, private limite = 10_000) {}

  atualizar(evento: EventoRecomendacao): void {
    const id = evento.projetoId;
    switch (evento.tipo) {
      case TiposEvento.RECOMENDACAO:
        recomendacoesGeradas.inc({ status: evento.dados.status });
        if (id !== undefined && !this.inicios.has(id)) {
          if (this.inicios.size >= this.limite) this.inicios.delete(this.inicios.keys().next().value as string);
          this.inicios.set(id, this.agora());
        }
        break;
      case TiposEvento.CONVITE_ACEITO:
        convitesRespondidos.inc({ resultado: "aceito" });
        break;
      case TiposEvento.CONVITE_RECUSADO:
        convitesRespondidos.inc({ resultado: "recusado" });
        break;
      case TiposEvento.MEMBRO_SUBSTITUIDO:
        substituicoesMembro.inc();
        break;
      case TiposEvento.EQUIPE_CONFIRMADA: {
        equipesConfirmadas.inc();
        const inicio = id !== undefined ? this.inicios.get(id) : undefined;
        if (inicio !== undefined && id !== undefined) {
          equipeFormacao.observe((this.agora() - inicio) / 1000);
          this.inicios.delete(id);
        }
        break;
      }
    }
  }
}
