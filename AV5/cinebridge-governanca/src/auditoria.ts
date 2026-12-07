import fs from "fs";
import path from "path";
import client from "prom-client";
import { logEstruturado } from "./logger";
import { registro } from "./observabilidade/metricas";

export interface RegistroAuditoria {
  em: string;
  regra: string;
  acao: string;
  motivo: string;
  detalhes: Record<string, unknown>;
  simulado: boolean;
}

const acoesTotal = new client.Counter({
  name: "cinebridge_governanca_acoes_total",
  help: "Ações autônomas executadas pela governança",
  labelNames: ["regra", "acao"],
  registers: [registro],
});

/** Log de auditoria das decisões da governança: memória (GET /auditoria), log JSON (Loki), métrica e arquivo opcional. */
export default class Auditoria {
  private itens: RegistroAuditoria[] = [];

  constructor(private arquivo?: string, private limite = 200, private agora: () => Date = () => new Date()) {
    if (arquivo) {
      try { fs.mkdirSync(path.dirname(arquivo), { recursive: true }); } catch { /* sem permissão: segue só com log */ }
    }
  }

  registrar(regra: string, acao: string, motivo: string, detalhes: Record<string, unknown> = {}, simulado = false): RegistroAuditoria {
    const item: RegistroAuditoria = { em: this.agora().toISOString(), regra, acao, motivo, detalhes, simulado };
    this.itens.push(item);
    if (this.itens.length > this.limite) this.itens.shift();
    acoesTotal.inc({ regra, acao });
    logEstruturado("info", "auditoria_governanca", { ...item });
    if (this.arquivo) {
      try { fs.appendFileSync(this.arquivo, JSON.stringify(item) + "\n"); } catch (erro) { logEstruturado("warn", "auditoria_arquivo_falhou", { erro: String(erro) }); }
    }
    return item;
  }

  recentes(n = 50): RegistroAuditoria[] {
    return this.itens.slice(-n).reverse();
  }
}
