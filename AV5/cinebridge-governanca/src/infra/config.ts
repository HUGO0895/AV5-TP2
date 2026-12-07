/** Configuração do cinebridge-governanca, lida de variáveis de ambiente (env/governanca.env no Docker). */

export function urlRabbit(): string {
  if (process.env.RABBITMQ_URL) return process.env.RABBITMQ_URL;
  const u = encodeURIComponent(process.env.RABBITMQ_USER ?? "guest");
  const s = encodeURIComponent(process.env.RABBITMQ_PASS ?? "guest");
  const host = process.env.RABBITMQ_HOST ?? "localhost";
  const porta = process.env.RABBITMQ_PORT ?? "5672";
  return `amqp://${u}:${s}@${host}:${porta}`;
}

export const portaHttp = (padrao: number): number => Number(process.env.PORT ?? padrao);

const num = (nome: string, padrao: number): number => {
  const v = process.env[nome];
  if (v === undefined || v === "") return padrao;
  const n = Number(v);
  return Number.isFinite(n) ? n : padrao;
};
const texto = (nome: string, padrao: string): string => (process.env[nome] ?? "") === "" ? padrao : (process.env[nome] as string);

const MIN = 60_000;

export interface ConfigGovernanca {
  prometheusUrl: string;
  /** De quanto em quanto tempo o motor consulta o Prometheus e avalia as regras. */
  intervaloMs: number;
  /** Se verdadeiro, as regras decidem e registram na auditoria, mas nada é publicado nem alterado. */
  simulacao: boolean;
  estrategia: { principalExcluida: string; rapida: string; limiteSegundos: number; janelaMs: number; retencaoMs: number };
  cache: { ttlInicialMs: number; maxInicial: number; ttlMinMs: number; ttlMaxMs: number; maxMaximo: number; acertoBaixo: number; acertoAlto: number; esfriamentoMs: number };
  escalonamento: { servicos: string[]; cpuAlta: number; cpuBaixa: number; janelaAltaMs: number; janelaBaixaMs: number; maxReplicas: number; rede?: string };
  retencao: {
    cadenciaMs: number;
    volumeLoki: string; limiteLokiMb: number; arquivoLoki: string; retencaoPadraoHoras: number; retencaoMinHoras: number; tenantLoki: string;
    volumeJaeger: string; limiteJaegerMb: number; amostragemMin: number;
  };
  dockerSocket: string;
  auditoriaArquivo?: string;
}

export function lerConfig(): ConfigGovernanca {
  return {
    prometheusUrl: texto("PROMETHEUS_URL", "http://localhost:9090").replace(/\/$/, ""),
    intervaloMs: num("INTERVALO_MS", 15_000),
    simulacao: process.env.GOVERNANCA_SIMULACAO === "true",
    estrategia: {
      principalExcluida: texto("ESTRATEGIA_RAPIDA", "regrasdeorcamento"),
      rapida: texto("ESTRATEGIA_RAPIDA", "regrasdeorcamento"),
      limiteSegundos: num("LATENCIA_LIMITE_S", 2),
      janelaMs: num("LATENCIA_JANELA_MS", 5 * MIN),
      retencaoMs: num("ESTRATEGIA_RETENCAO_MS", 10 * MIN),
    },
    cache: {
      ttlInicialMs: num("CACHE_TTL_INICIAL_MS", 60_000),
      maxInicial: num("CACHE_MAX_INICIAL", 500),
      ttlMinMs: num("CACHE_TTL_MIN_MS", 5_000),
      ttlMaxMs: num("CACHE_TTL_MAX_MS", 30 * MIN),
      maxMaximo: num("CACHE_MAX_MAXIMO", 5_000),
      acertoBaixo: num("CACHE_ACERTO_BAIXO", 0.3),
      acertoAlto: num("CACHE_ACERTO_ALTO", 0.8),
      esfriamentoMs: num("CACHE_ESFRIAMENTO_MS", 5 * MIN),
    },
    escalonamento: {
      servicos: texto("SERVICOS_ESCALAVEIS", "cinebridge-api,cinebridge-profissionais,cinebridge-projetos,cinebridge-notificacoes").split(",").map((s) => s.trim()).filter(Boolean),
      cpuAlta: num("CPU_ALTA", 70),
      cpuBaixa: num("CPU_BAIXA", 30),
      janelaAltaMs: num("CPU_JANELA_ALTA_MS", 10 * MIN),
      janelaBaixaMs: num("CPU_JANELA_BAIXA_MS", 5 * MIN),
      maxReplicas: num("MAX_REPLICAS", 3),
      rede: process.env.REDE_DOCKER || undefined,
    },
    retencao: {
      cadenciaMs: num("RETENCAO_CADENCIA_MS", MIN),
      volumeLoki: texto("VOLUME_LOKI", "loki-data"),
      limiteLokiMb: num("LIMITE_LOKI_MB", 500),
      arquivoLoki: texto("LOKI_OVERRIDES_ARQUIVO", "/loki-overrides/overrides.yaml"),
      retencaoPadraoHoras: num("LOKI_RETENCAO_PADRAO_H", 168),
      retencaoMinHoras: num("LOKI_RETENCAO_MIN_H", 24),
      tenantLoki: texto("LOKI_TENANT", "fake"),
      volumeJaeger: texto("VOLUME_JAEGER", "jaeger-data"),
      limiteJaegerMb: num("LIMITE_JAEGER_MB", 500),
      amostragemMin: num("AMOSTRAGEM_MIN", 0.05),
    },
    dockerSocket: texto("DOCKER_SOCKET", "/var/run/docker.sock"),
    auditoriaArquivo: process.env.AUDITORIA_ARQUIVO || undefined,
  };
}
