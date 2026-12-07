import { ConfigGovernanca } from "../infra/config";
import Regra, { Ambiente } from "./Regra";

/**
 * Ação 2: taxa de acerto do cache abaixo de 30% → aumenta o tempo de expiração e o tamanho;
 * acima de 80% → reduz o tempo de expiração (evita servir dados desatualizados).
 * Mantém o estado que ela mesma publicou e respeita um intervalo mínimo entre ajustes.
 */
export default class RegraCache implements Regra {
  readonly nome = "cache";
  private ttlMs: number;
  private maxEntradas: number;
  private ultimoAjuste = -Infinity;

  constructor(private amb: Ambiente, private cfg: ConfigGovernanca["cache"]) {
    this.ttlMs = cfg.ttlInicialMs;
    this.maxEntradas = cfg.maxInicial;
  }

  static readonly CONSULTA =
    "sum(rate(cinebridge_cache_acertos_total[2m])) / (sum(rate(cinebridge_cache_acertos_total[2m])) + sum(rate(cinebridge_cache_erros_total[2m])))";

  get estado(): { ttlMs: number; maxEntradas: number } { return { ttlMs: this.ttlMs, maxEntradas: this.maxEntradas }; }

  async avaliar(): Promise<void> {
    const { agora, publicador, auditoria, simulacao } = this.amb;
    if (agora() - this.ultimoAjuste < this.cfg.esfriamentoMs) return;
    const taxa = await this.amb.metricas.consultar(RegraCache.CONSULTA);
    if (taxa === undefined) return;

    let ttl = this.ttlMs;
    let max = this.maxEntradas;
    let motivo: string;
    if (taxa < this.cfg.acertoBaixo) {
      ttl = Math.min(this.cfg.ttlMaxMs, ttl * 2);
      max = Math.min(this.cfg.maxMaximo, max * 2);
      motivo = `taxa de acerto do cache em ${(taxa * 100).toFixed(0)}% (abaixo de ${this.cfg.acertoBaixo * 100}%): aumentando expiração e tamanho`;
    } else if (taxa > this.cfg.acertoAlto) {
      ttl = Math.max(this.cfg.ttlMinMs, Math.round(ttl / 2));
      motivo = `taxa de acerto do cache em ${(taxa * 100).toFixed(0)}% (acima de ${this.cfg.acertoAlto * 100}%): reduzindo a expiração para evitar dados desatualizados`;
    } else return;

    if (ttl === this.ttlMs && max === this.maxEntradas) return; // já no limite
    const antes = this.estado;
    if (!simulacao) await publicador.publicar({ tipo: "cache", ttlMs: ttl, maxEntradas: max, motivo });
    this.ttlMs = ttl;
    this.maxEntradas = max;
    this.ultimoAjuste = agora();
    auditoria.registrar(this.nome, "ajustar_cache", motivo, { taxaAcerto: taxa, antes, depois: this.estado }, simulacao);
  }
}
