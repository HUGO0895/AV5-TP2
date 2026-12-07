import { ConfigGovernanca } from "../infra/config";
import Regra, { Ambiente, Persistencia } from "./Regra";

/**
 * Ação 1: se a latência do recomendador principal passa de 2 s por mais de 5 min, manda o cinebridge-api
 * usar a estratégia rápida (regras de orçamento) e audita. Depois de um tempo de retenção, volta ao principal
 * para "sondar": se continuar lento, a regra troca de novo.
 */
export default class RegraEstrategia implements Regra {
  readonly nome = "estrategia";
  private lenta: Persistencia;
  private forcadaDesde?: number;

  constructor(private amb: Ambiente, private cfg: ConfigGovernanca["estrategia"]) {
    this.lenta = new Persistencia(amb.agora);
  }

  /** Latência média (s) das operações de recomendação, excluindo a estratégia rápida (que é o destino da troca). */
  consultaLatencia(): string {
    const f = `{algoritmo!="${this.cfg.principalExcluida}"}`;
    return `sum(rate(cinebridge_recomendacao_duracao_segundos_sum${f}[1m])) / sum(rate(cinebridge_recomendacao_duracao_segundos_count${f}[1m]))`;
  }

  async avaliar(): Promise<void> {
    const { agora, publicador, auditoria, simulacao } = this.amb;

    if (this.forcadaDesde !== undefined) {
      if (agora() - this.forcadaDesde < this.cfg.retencaoMs) return;
      this.forcadaDesde = undefined;
      this.lenta.zerar();
      const motivo = "fim do período de retenção: voltando ao recomendador principal para reavaliar a latência";
      if (!simulacao) await publicador.publicar({ tipo: "estrategia", estrategia: null, motivo });
      auditoria.registrar(this.nome, "liberar_estrategia", motivo, {}, simulacao);
      return;
    }

    const latencia = await this.amb.metricas.consultar(this.consultaLatencia());
    const duracao = this.lenta.observar(latencia !== undefined && latencia > this.cfg.limiteSegundos);
    if (duracao <= this.cfg.janelaMs || latencia === undefined) return;

    const motivo = `latência do recomendador principal em ${latencia.toFixed(2)} s (limite ${this.cfg.limiteSegundos} s) há mais de ${Math.round(this.cfg.janelaMs / 60_000)} min`;
    if (!simulacao) await publicador.publicar({ tipo: "estrategia", estrategia: this.cfg.rapida, motivo });
    this.forcadaDesde = agora();
    this.lenta.zerar();
    auditoria.registrar(this.nome, "trocar_estrategia", motivo, { para: this.cfg.rapida, latenciaSegundos: latencia }, simulacao);
  }
}
