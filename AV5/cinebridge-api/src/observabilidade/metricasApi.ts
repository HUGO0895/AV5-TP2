import client from "prom-client";
import { BUCKETS_LATENCIA, registro } from "./metricas";

/** Métricas específicas do domínio do cinebridge-api (recomendação, convites, cache e configuração dinâmica). */

export const recomendacaoDuracao = new client.Histogram({
  name: "cinebridge_recomendacao_duracao_segundos",
  help: "Tempo total de cada operação de recomendação (inclui as consultas via RabbitMQ)",
  labelNames: ["algoritmo", "operacao"],
  buckets: BUCKETS_LATENCIA,
  registers: [registro],
});
export const recomendacoesTotal = new client.Counter({
  name: "cinebridge_recomendacoes_total",
  help: "Operações de recomendação por algoritmo, operação e resultado",
  labelNames: ["algoritmo", "operacao", "resultado"],
  registers: [registro],
});
export const algoritmoExecucao = new client.Histogram({
  name: "cinebridge_algoritmo_execucao_segundos",
  help: "Tempo de execução do algoritmo de recomendação em si (sem rede)",
  labelNames: ["algoritmo"],
  buckets: [0.0005, 0.001, 0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [registro],
});
export const recomendacaoPontuacao = new client.Histogram({
  name: "cinebridge_recomendacao_pontuacao",
  help: "Qualidade da equipe recomendada: média das notas (1 a 5) dos membros escolhidos",
  labelNames: ["algoritmo"],
  buckets: [1, 2, 3, 3.5, 4, 4.5, 5],
  registers: [registro],
});
export const recomendacaoCobertura = new client.Histogram({
  name: "cinebridge_recomendacao_cobertura_ratio",
  help: "Fração dos papéis pedidos que a recomendação conseguiu preencher",
  labelNames: ["algoritmo"],
  buckets: [0.25, 0.5, 0.75, 1],
  registers: [registro],
});

export const recomendacoesGeradas = new client.Counter({
  name: "cinebridge_recomendacoes_geradas_total",
  help: "Equipes recomendadas, por status da equipe",
  labelNames: ["status"],
  registers: [registro],
});
export const convitesRespondidos = new client.Counter({
  name: "cinebridge_convites_total",
  help: "Convites respondidos pelos profissionais",
  labelNames: ["resultado"],
  registers: [registro],
});
export const substituicoesMembro = new client.Counter({
  name: "cinebridge_membros_substituidos_total",
  help: "Membros de equipe substituídos",
  registers: [registro],
});
export const equipesConfirmadas = new client.Counter({
  name: "cinebridge_equipes_confirmadas_total",
  help: "Equipes com todos os convites aceitos",
  registers: [registro],
});
export const equipeFormacao = new client.Histogram({
  name: "cinebridge_equipe_formacao_segundos",
  help: "Tempo entre a primeira recomendação de um projeto e a confirmação de toda a equipe",
  buckets: [1, 5, 15, 30, 60, 120, 300, 600, 1800, 3600],
  registers: [registro],
});

export const cacheAcertos = new client.Counter({
  name: "cinebridge_cache_acertos_total",
  help: "Consultas atendidas pelo cache de recomendações",
  registers: [registro],
});
export const cacheErros = new client.Counter({
  name: "cinebridge_cache_erros_total",
  help: "Consultas que não estavam no cache (ou tinham expirado)",
  registers: [registro],
});
export const cacheEntradas = new client.Gauge({
  name: "cinebridge_cache_entradas",
  help: "Entradas guardadas no cache de recomendações",
  registers: [registro],
});

export const configCacheTtl = new client.Gauge({
  name: "cinebridge_config_cache_ttl_ms",
  help: "Tempo de expiração do cache em vigor (ms)",
  registers: [registro],
});
export const configCacheMax = new client.Gauge({
  name: "cinebridge_config_cache_max_entradas",
  help: "Tamanho máximo do cache em vigor (entradas)",
  registers: [registro],
});
export const configCacheAtivo = new client.Gauge({
  name: "cinebridge_config_cache_ativo",
  help: "1 se o cache de recomendações está ligado",
  registers: [registro],
});
export const configEstrategiaForcada = new client.Gauge({
  name: "cinebridge_config_estrategia_forcada",
  help: "1 para a estratégia imposta pela governança (nenhuma: estratégia=\"nenhuma\")",
  labelNames: ["estrategia"],
  registers: [registro],
});
export const configMudancas = new client.Counter({
  name: "cinebridge_config_mudancas_total",
  help: "Mudanças de configuração aplicadas a este serviço, por tipo",
  labelNames: ["tipo"],
  registers: [registro],
});
export const estrategiaSubstituicoes = new client.Counter({
  name: "cinebridge_estrategia_substituicoes_total",
  help: "Pedidos que tiveram a estratégia trocada pela governança",
  labelNames: ["de", "para"],
  registers: [registro],
});
