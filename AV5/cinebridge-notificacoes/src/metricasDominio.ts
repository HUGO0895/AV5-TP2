import client from "prom-client";
import { registro } from "./observabilidade/metricas";

export const notificacoesEntregues = new client.Counter({
  name: "cinebridge_notificacoes_entregues_total",
  help: "Notificações entregues por canal e tipo de evento",
  labelNames: ["canal", "tipo_evento"],
  registers: [registro],
});

export const notificacoesFalhas = new client.Counter({
  name: "cinebridge_notificacoes_falhas_total",
  help: "Notificações que falharam na entrega, por canal",
  labelNames: ["canal"],
  registers: [registro],
});
