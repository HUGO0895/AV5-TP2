import Auditoria from "../auditoria";
import { ControleContainers } from "../docker";
import { PublicaConfiguracao } from "../publicador";
import { FonteMetricas } from "../prometheus";

/** Tudo que uma regra precisa do mundo exterior; nos testes tudo isso é substituído por dublês. */
export interface Ambiente {
  metricas: FonteMetricas;
  publicador: PublicaConfiguracao;
  docker: ControleContainers;
  auditoria: Auditoria;
  agora: () => number;
  /** Em modo simulação a regra decide e audita, mas não executa nada. */
  simulacao: boolean;
}

export default interface Regra {
  readonly nome: string;
  /** De quanto em quanto tempo a regra deve ser avaliada (o motor respeita). */
  readonly cadenciaMs?: number;
  avaliar(): Promise<void>;
}

/** Quanto tempo contínuo uma condição está verdadeira (para regras do tipo "por mais de N minutos"). */
export class Persistencia {
  private desde?: number;
  constructor(private agora: () => number) {}

  /** Informa se a condição vale agora; devolve há quanto tempo (ms) ela vale sem interrupção (0 se acabou de começar). */
  observar(vale: boolean): number {
    if (!vale) { this.desde = undefined; return -1; }
    this.desde ??= this.agora();
    return this.agora() - this.desde;
  }

  zerar(): void { this.desde = undefined; }
}
