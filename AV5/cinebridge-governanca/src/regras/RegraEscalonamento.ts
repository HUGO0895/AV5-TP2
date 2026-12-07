import { ConfigGovernanca } from "../infra/config";
import Regra, { Ambiente, Persistencia } from "./Regra";
import client from "prom-client";
import { registro } from "../observabilidade/metricas";

const replicasGauge = new client.Gauge({
  name: "cinebridge_governanca_replicas",
  help: "Réplicas extras criadas pela governança, por serviço",
  labelNames: ["servico"],
  registers: [registro],
});
const cpuGauge = new client.Gauge({
  name: "cinebridge_governanca_cpu_percentual",
  help: "CPU média (% de um núcleo) por serviço, como a governança a enxergou",
  labelNames: ["servico"],
  registers: [registro],
});

/**
 * Ação 3: CPU média de um serviço acima de 70% por mais de 10 min → sobe um novo container do mesmo serviço
 * (pela API do Docker, na mesma rede, com o nome do serviço como alias); abaixo de 30% → encerra as réplicas extras.
 */
export default class RegraEscalonamento implements Regra {
  readonly nome = "escalonamento";
  private alta = new Map<string, Persistencia>();
  private baixa = new Map<string, Persistencia>();

  constructor(private amb: Ambiente, private cfg: ConfigGovernanca["escalonamento"]) {}

  static consultaCpu(servico: string): string {
    return `avg(rate(container_cpu_usage_seconds_total{container_label_com_docker_compose_service="${servico}"}[1m])) * 100`;
  }

  private p(mapa: Map<string, Persistencia>, servico: string): Persistencia {
    if (!mapa.has(servico)) mapa.set(servico, new Persistencia(this.amb.agora));
    return mapa.get(servico)!;
  }

  async avaliar(): Promise<void> {
    for (const servico of this.cfg.servicos) await this.avaliarServico(servico);
  }

  private async avaliarServico(servico: string): Promise<void> {
    const { docker, auditoria, simulacao } = this.amb;
    const cpu = await this.amb.metricas.consultar(RegraEscalonamento.consultaCpu(servico));
    if (cpu === undefined) { this.p(this.alta, servico).zerar(); this.p(this.baixa, servico).zerar(); return; }
    cpuGauge.set({ servico }, cpu);

    const tempoAlta = this.p(this.alta, servico).observar(cpu > this.cfg.cpuAlta);
    const tempoBaixa = this.p(this.baixa, servico).observar(cpu < this.cfg.cpuBaixa);

    if (tempoAlta > this.cfg.janelaAltaMs) {
      const extras = await docker.contarReplicas(servico);
      this.p(this.alta, servico).zerar();
      if (extras + 1 >= this.cfg.maxReplicas) return; // original + extras já no limite
      const motivo = `CPU média de ${cpu.toFixed(0)}% (limite ${this.cfg.cpuAlta}%) há mais de ${Math.round(this.cfg.janelaAltaMs / 60_000)} min`;
      const nome = simulacao ? "(simulação)" : await docker.criarReplica(servico);
      replicasGauge.set({ servico }, extras + 1);
      auditoria.registrar(this.nome, "subir_replica", motivo, { servico, replica: nome, cpu, replicasExtras: extras + 1 }, simulacao);
    } else if (tempoBaixa > this.cfg.janelaBaixaMs) {
      const extras = await docker.contarReplicas(servico);
      this.p(this.baixa, servico).zerar();
      replicasGauge.set({ servico }, extras);
      if (extras === 0) return;
      const motivo = `CPU média de ${cpu.toFixed(0)}% (abaixo de ${this.cfg.cpuBaixa}%) há mais de ${Math.round(this.cfg.janelaBaixaMs / 60_000)} min: encerrando réplica extra`;
      const nome = simulacao ? "(simulação)" : await docker.removerReplica(servico);
      replicasGauge.set({ servico }, extras - 1);
      auditoria.registrar(this.nome, "remover_replica", motivo, { servico, replica: nome, cpu, replicasExtras: extras - 1 }, simulacao);
    }
  }
}
