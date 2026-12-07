/** Porta de leitura de métricas (o Prometheus em produção, um dublê nos testes). */
export interface FonteMetricas {
  /** Valor instantâneo de uma consulta PromQL; undefined se não há dados (ou o resultado é NaN). */
  consultar(promql: string): Promise<number | undefined>;
}

export class ClientePrometheus implements FonteMetricas {
  constructor(private base: string, private http: typeof fetch = fetch, private timeoutMs = 5_000) {}

  async consultar(promql: string): Promise<number | undefined> {
    const resposta = await this.http(`${this.base}/api/v1/query?query=${encodeURIComponent(promql)}`, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!resposta.ok) throw new Error(`Prometheus respondeu ${resposta.status}`);
    const corpo = (await resposta.json()) as { status: string; data?: { result?: Array<{ value?: [number, string] }> } };
    if (corpo.status !== "success") throw new Error("Consulta ao Prometheus falhou");
    const bruto = corpo.data?.result?.[0]?.value?.[1];
    if (bruto === undefined) return undefined;
    const valor = Number(bruto);
    return Number.isFinite(valor) ? valor : undefined;
  }
}
