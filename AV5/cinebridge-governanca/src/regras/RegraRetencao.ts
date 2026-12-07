import fs from "fs";
import path from "path";
import { ConfigGovernanca } from "../infra/config";
import Regra, { Ambiente } from "./Regra";

const MB = 1024 * 1024;

/** Escreve o arquivo de "runtime config" do Loki com a retenção por tenant (o Loki recarrega sozinho). */
export function gravarRetencaoLoki(arquivo: string, tenant: string, horas: number): void {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const conteudo = `overrides:\n  "${tenant}":\n    retention_period: ${horas}h\n`;
  const tmp = `${arquivo}.tmp`;
  fs.writeFileSync(tmp, conteudo);
  fs.renameSync(tmp, arquivo);
}

/**
 * Ação 4: rotação de logs e compactação de rastreamentos conforme o volume de dados cresce.
 *  - Loki: se o volume passa do limite, reduz a retenção (168h → 84h → ... até o mínimo); o compactor do Loki apaga o excedente.
 *    Quando o volume cai para menos da metade do limite, a retenção volta a subir um degrau.
 *  - Jaeger: se o volume passa do limite, reduz a taxa de amostragem de traces em todos os serviços (e o Badger compacta/expira
 *    pelo TTL); quando o volume cai, a amostragem sobe de novo até 100%.
 * (A rotação dos arquivos de log do próprio Docker é feita no docker-compose com max-size/max-file.)
 */
export default class RegraRetencao implements Regra {
  readonly nome = "retencao";
  readonly cadenciaMs: number;
  private horasLoki: number;
  private amostragem = 1;

  constructor(private amb: Ambiente, private cfg: ConfigGovernanca["retencao"]) {
    this.cadenciaMs = cfg.cadenciaMs;
    this.horasLoki = cfg.retencaoPadraoHoras;
  }

  get estado(): { retencaoLokiHoras: number; amostragem: number } { return { retencaoLokiHoras: this.horasLoki, amostragem: this.amostragem }; }

  async avaliar(): Promise<void> {
    await this.avaliarLoki();
    await this.avaliarJaeger();
  }

  private async avaliarLoki(): Promise<void> {
    const { docker, auditoria, simulacao } = this.amb;
    const bytes = await docker.tamanhoVolume(this.cfg.volumeLoki);
    if (bytes === undefined) return;
    const mb = bytes / MB;
    let novas = this.horasLoki;
    if (mb > this.cfg.limiteLokiMb) novas = Math.max(this.cfg.retencaoMinHoras, Math.floor(this.horasLoki / 2));
    else if (mb < this.cfg.limiteLokiMb / 2) novas = Math.min(this.cfg.retencaoPadraoHoras, this.horasLoki * 2);
    if (novas === this.horasLoki) return;
    const motivo = mb > this.cfg.limiteLokiMb
      ? `volume de logs (Loki) em ${mb.toFixed(0)} MB, acima de ${this.cfg.limiteLokiMb} MB: reduzindo retenção`
      : `volume de logs (Loki) em ${mb.toFixed(0)} MB, abaixo da metade do limite: ampliando retenção`;
    if (!simulacao) gravarRetencaoLoki(this.cfg.arquivoLoki, this.cfg.tenantLoki, novas);
    const antes = this.horasLoki;
    this.horasLoki = novas;
    auditoria.registrar(this.nome, "ajustar_retencao_logs", motivo, { volumeMb: Math.round(mb), retencaoAntesHoras: antes, retencaoDepoisHoras: novas }, simulacao);
  }

  private async avaliarJaeger(): Promise<void> {
    const { docker, auditoria, publicador, simulacao } = this.amb;
    const bytes = await docker.tamanhoVolume(this.cfg.volumeJaeger);
    if (bytes === undefined) return;
    const mb = bytes / MB;
    let nova = this.amostragem;
    if (mb > this.cfg.limiteJaegerMb) nova = Math.max(this.cfg.amostragemMin, this.amostragem / 2);
    else if (mb < this.cfg.limiteJaegerMb / 2) nova = Math.min(1, this.amostragem * 2);
    if (nova === this.amostragem) return;
    const motivo = mb > this.cfg.limiteJaegerMb
      ? `volume de rastreamentos (Jaeger) em ${mb.toFixed(0)} MB, acima de ${this.cfg.limiteJaegerMb} MB: reduzindo amostragem`
      : `volume de rastreamentos (Jaeger) em ${mb.toFixed(0)} MB, abaixo da metade do limite: ampliando amostragem`;
    if (!simulacao) await publicador.publicar({ tipo: "amostragem", razao: nova, motivo });
    const antes = this.amostragem;
    this.amostragem = nova;
    auditoria.registrar(this.nome, "ajustar_amostragem_traces", motivo, { volumeMb: Math.round(mb), amostragemAntes: antes, amostragemDepois: nova }, simulacao);
  }
}
