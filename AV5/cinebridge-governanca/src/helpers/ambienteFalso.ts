import Auditoria from "../auditoria";
import { ControleContainers } from "../docker";
import { Ambiente } from "../regras/Regra";
import { MensagemConfiguracao } from "../observabilidade/configuracaoRemota";

export class RelogioFalso {
  t = 1_000_000;
  agora = () => this.t;
  avancar(ms: number) { this.t += ms; }
}

/** Dublê completo do ambiente: métricas por consulta, mensagens publicadas, containers e volumes em memória. */
export function ambienteFalso(opcoes: { simulacao?: boolean } = {}) {
  const relogio = new RelogioFalso();
  const valores = new Map<string, number | undefined>();
  const publicadas: MensagemConfiguracao[] = [];
  const replicas = new Map<string, string[]>();
  const volumes = new Map<string, number>();
  const docker: ControleContainers = {
    async contarReplicas(s) { return replicas.get(s)?.length ?? 0; },
    async criarReplica(s) { const n = `${s}-replica-${(replicas.get(s)?.length ?? 0) + 1}`; replicas.set(s, [...(replicas.get(s) ?? []), n]); return n; },
    async removerReplica(s) { const l = replicas.get(s) ?? []; const n = l.pop(); replicas.set(s, l); return n; },
    async tamanhoVolume(sufixo) { return volumes.get(sufixo); },
  };
  const auditoria = new Auditoria(undefined, 200, () => new Date(relogio.t));
  const ambiente: Ambiente = {
    metricas: { consultar: async (q) => { for (const [trecho, v] of valores) if (q.includes(trecho)) return v; return undefined; } },
    publicador: { publicar: async (m) => { publicadas.push(m); } },
    docker, auditoria, agora: relogio.agora, simulacao: opcoes.simulacao ?? false,
  };
  return { ambiente, relogio, valores, publicadas, replicas, volumes, auditoria };
}
