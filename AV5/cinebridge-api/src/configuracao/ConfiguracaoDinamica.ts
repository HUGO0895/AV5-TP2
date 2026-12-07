import { logEstruturado } from "../logger";
import {
  configCacheAtivo, configCacheMax, configCacheTtl, configEstrategiaForcada, configMudancas, estrategiaSubstituicoes,
} from "../observabilidade/metricasApi";

export interface EstadoConfiguracao {
  /** Estratégia imposta pela governança a todos os pedidos (null = vale o que o pedido informar). */
  estrategiaForcada: string | null;
  /** Tempo de expiração das entradas do cache de recomendações (ms). */
  cacheTtlMs: number;
  /** Máximo de entradas do cache (a mais antiga sai quando enche). */
  cacheMaxEntradas: number;
  /** Cache ligado? Desligado, o decorator de cache só repassa a chamada. */
  cacheAtivo: boolean;
  /** Se verdadeiro, o cache é aplicado a todo pedido, mesmo sem "decoradores": ["cache"]. */
  cachePadrao: boolean;
}

export const LIMITES = { ttlMinMs: 1_000, ttlMaxMs: 3_600_000, maxMinEntradas: 10, maxMaxEntradas: 100_000 } as const;

const limitar = (valor: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(valor)));

function doAmbiente(): Partial<EstadoConfiguracao> {
  const n = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
  const ttl = n(process.env.CACHE_TTL_MS);
  const max = n(process.env.CACHE_MAX_ENTRADAS);
  return {
    cacheTtlMs: ttl !== undefined && Number.isFinite(ttl) ? ttl : undefined,
    cacheMaxEntradas: max !== undefined && Number.isFinite(max) ? max : undefined,
    cacheAtivo: process.env.CACHE_ATIVO === undefined ? undefined : process.env.CACHE_ATIVO !== "false",
    cachePadrao: process.env.CACHE_RECOMENDACAO_PADRAO === "true",
  };
}

/**
 * Configuração que o cinebridge-governanca altera em tempo de execução, sem reiniciar o serviço.
 * Cada mudança é registrada em log (auditoria local) e refletida em métricas, para o painel "Evolução Dinâmica".
 */
export class ConfiguracaoDinamica {
  private estado: EstadoConfiguracao;

  constructor(inicial: Partial<EstadoConfiguracao> = {}) {
    const definidos = Object.fromEntries(Object.entries(inicial).filter(([, v]) => v !== undefined));
    this.estado = {
      estrategiaForcada: null,
      cacheTtlMs: 60_000,
      cacheMaxEntradas: 500,
      cacheAtivo: true,
      cachePadrao: false,
      ...definidos,
    } as EstadoConfiguracao;
    this.estado.cacheTtlMs = limitar(this.estado.cacheTtlMs, LIMITES.ttlMinMs, LIMITES.ttlMaxMs);
    this.estado.cacheMaxEntradas = limitar(this.estado.cacheMaxEntradas, LIMITES.maxMinEntradas, LIMITES.maxMaxEntradas);
    this.publicarMetricas();
  }

  get estrategiaForcada(): string | null { return this.estado.estrategiaForcada; }
  get cacheTtlMs(): number { return this.estado.cacheTtlMs; }
  get cacheMaxEntradas(): number { return this.estado.cacheMaxEntradas; }
  get cacheAtivo(): boolean { return this.estado.cacheAtivo; }
  get cachePadrao(): boolean { return this.estado.cachePadrao; }

  instantaneo(): EstadoConfiguracao { return { ...this.estado }; }

  /**
   * Decide qual estratégia atende o pedido. Com uma estratégia imposta, o nome é trocado e os parâmetros
   * específicos do algoritmo original são descartados (só decoradores e cache continuam valendo).
   */
  resolverEstrategia(nome: string, parametros: Record<string, any> = {}): { nome: string; parametros: Record<string, any>; substituida: boolean } {
    const forcada = this.estado.estrategiaForcada;
    if (!forcada || forcada.toLowerCase() === nome.toLowerCase()) return { nome, parametros, substituida: false };
    const { decoradores, cache } = parametros;
    estrategiaSubstituicoes.inc({ de: nome.toLowerCase(), para: forcada });
    return { nome: forcada, parametros: { ...(decoradores ? { decoradores } : {}), ...(cache ? { cache } : {}) }, substituida: true };
  }

  /** Impõe (ou libera, com null) a estratégia. `validas` é a lista de nomes aceitos; nome desconhecido é recusado. */
  definirEstrategiaForcada(estrategia: string | null, validas: string[], motivo?: string, origem?: string): boolean {
    const nome = estrategia === null ? null : estrategia.toLowerCase();
    if (nome !== null && !validas.includes(nome)) {
      logEstruturado("warn", "configuracao_recusada", { tipo: "estrategia", estrategia, validas });
      return false;
    }
    const antes = this.estado.estrategiaForcada;
    this.estado.estrategiaForcada = nome;
    this.registrarMudanca("estrategia", { antes, depois: nome }, motivo, origem);
    return true;
  }

  /** Ajusta o cache (TTL, tamanho, ligado/desligado) respeitando os limites de segurança. */
  definirCache(mudanca: { ttlMs?: number; maxEntradas?: number; ativo?: boolean }, motivo?: string, origem?: string): void {
    const antes = { ttlMs: this.estado.cacheTtlMs, maxEntradas: this.estado.cacheMaxEntradas, ativo: this.estado.cacheAtivo };
    if (typeof mudanca.ttlMs === "number" && Number.isFinite(mudanca.ttlMs)) this.estado.cacheTtlMs = limitar(mudanca.ttlMs, LIMITES.ttlMinMs, LIMITES.ttlMaxMs);
    if (typeof mudanca.maxEntradas === "number" && Number.isFinite(mudanca.maxEntradas)) this.estado.cacheMaxEntradas = limitar(mudanca.maxEntradas, LIMITES.maxMinEntradas, LIMITES.maxMaxEntradas);
    if (typeof mudanca.ativo === "boolean") this.estado.cacheAtivo = mudanca.ativo;
    this.registrarMudanca("cache", { antes, depois: { ttlMs: this.estado.cacheTtlMs, maxEntradas: this.estado.cacheMaxEntradas, ativo: this.estado.cacheAtivo } }, motivo, origem);
  }

  private registrarMudanca(tipo: string, detalhe: Record<string, unknown>, motivo?: string, origem?: string): void {
    configMudancas.inc({ tipo });
    this.publicarMetricas();
    logEstruturado("info", "configuracao_alterada", { tipo, ...detalhe, motivo, origem });
  }

  private publicarMetricas(): void {
    configCacheTtl.set(this.estado.cacheTtlMs);
    configCacheMax.set(this.estado.cacheMaxEntradas);
    configCacheAtivo.set(this.estado.cacheAtivo ? 1 : 0);
    configEstrategiaForcada.reset();
    configEstrategiaForcada.set({ estrategia: this.estado.estrategiaForcada ?? "nenhuma" }, 1);
  }
}

export const configuracao = new ConfiguracaoDinamica(doAmbiente());
