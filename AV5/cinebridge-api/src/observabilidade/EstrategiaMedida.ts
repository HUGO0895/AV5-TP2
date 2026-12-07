import { Papel } from "../Equipe/Enum/papel";
import Profissional from "../Equipe/Modelo/Profissional";
import Projeto from "../Projetos/Modelo/projetos";
import RecomendacaoStrategy from "../Strategy/RecomendacaoStrategy";
import { algoritmoExecucao } from "./metricasApi";

/** Decorator que mede o tempo de execução do algoritmo (histograma por nome de algoritmo). */
export default class EstrategiaMedida implements RecomendacaoStrategy {
  constructor(private readonly algoritmo: string, private readonly interna: RecomendacaoStrategy) {}

  recomendar(projeto: Projeto, profissionais: Array<Profissional>): Map<Papel, Profissional> {
    const inicio = process.hrtime.bigint();
    try {
      return this.interna.recomendar(projeto, profissionais);
    } finally {
      algoritmoExecucao.observe({ algoritmo: this.algoritmo }, Number(process.hrtime.bigint() - inicio) / 1e9);
    }
  }
}
