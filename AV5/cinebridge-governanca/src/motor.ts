import client from "prom-client";
import { logEstruturado } from "./logger";
import { registro } from "./observabilidade/metricas";
import Regra from "./regras/Regra";

const ciclos = new client.Counter({ name: "cinebridge_governanca_ciclos_total", help: "Ciclos de avaliação das regras", labelNames: ["resultado"], registers: [registro] });
const falhasRegra = new client.Counter({ name: "cinebridge_governanca_falhas_regra_total", help: "Falhas ao avaliar uma regra", labelNames: ["regra"], registers: [registro] });

/** Avalia as regras periodicamente. Uma regra que falha (Prometheus fora, Docker indisponível) não derruba as outras. */
export default class Motor {
  private temporizador?: NodeJS.Timeout;
  private ultima = new Map<string, number>();
  private emAndamento = false;

  constructor(private regras: Regra[], private intervaloMs: number, private agora: () => number = Date.now) {}

  async ciclo(): Promise<void> {
    if (this.emAndamento) return;
    this.emAndamento = true;
    try {
      for (const regra of this.regras) {
        const ultima = this.ultima.get(regra.nome);
        if (regra.cadenciaMs && ultima !== undefined && this.agora() - ultima < regra.cadenciaMs) continue;
        this.ultima.set(regra.nome, this.agora());
        try {
          await regra.avaliar();
        } catch (erro) {
          falhasRegra.inc({ regra: regra.nome });
          logEstruturado("warn", "regra_falhou", { regra: regra.nome, erro: String(erro) });
        }
      }
      ciclos.inc({ resultado: "ok" });
    } finally {
      this.emAndamento = false;
    }
  }

  iniciar(): void {
    this.temporizador = setInterval(() => void this.ciclo(), this.intervaloMs);
    this.temporizador.unref?.();
    logEstruturado("info", "motor_iniciado", { regras: this.regras.map((r) => r.nome), intervaloMs: this.intervaloMs });
  }

  parar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }
}
