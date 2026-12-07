import http from "http";

/** Porta de controle de containers (a API do Docker em produção, um dublê nos testes). */
export interface ControleContainers {
  /** Quantas réplicas extras (criadas pela governança) existem para o serviço. */
  contarReplicas(servico: string): Promise<number>;
  criarReplica(servico: string): Promise<string>;
  /** Remove a réplica extra mais recente; devolve o nome removido (ou undefined se não havia). */
  removerReplica(servico: string): Promise<string | undefined>;
  /** Tamanho em bytes dos volumes cujo nome termina com `sufixo`. */
  tamanhoVolume(sufixo: string): Promise<number | undefined>;
}

export const ROTULO_SERVICO = "com.docker.compose.service";
export const ROTULO_REPLICA = "cinebridge.replica";

interface RespostaDocker { status: number; corpo: any }

/** Cliente mínimo da Docker Engine API pelo socket Unix (no Windows com Docker Desktop o container também enxerga /var/run/docker.sock). */
export class ClienteDocker implements ControleContainers {
  constructor(private socket: string, private redeFixa?: string) {}

  private pedir(metodo: string, caminho: string, corpo?: unknown): Promise<RespostaDocker> {
    return new Promise((resolve, reject) => {
      const dados = corpo === undefined ? undefined : JSON.stringify(corpo);
      const req = http.request(
        { socketPath: this.socket, path: `/v1.41${caminho}`, method: metodo, headers: dados ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(dados) } : {} },
        (res) => {
          const partes: Buffer[] = [];
          res.on("data", (c) => partes.push(c));
          res.on("end", () => {
            const texto = Buffer.concat(partes).toString("utf8");
            let json: unknown = texto;
            try { json = texto ? JSON.parse(texto) : undefined; } catch { /* resposta não-JSON */ }
            resolve({ status: res.statusCode ?? 0, corpo: json });
          });
        }
      );
      req.setTimeout(30_000, () => req.destroy(new Error("Tempo esgotado falando com o Docker")));
      req.on("error", reject);
      if (dados) req.write(dados);
      req.end();
    });
  }

  private async exigir(r: RespostaDocker, acao: string): Promise<any> {
    if (r.status >= 400) throw new Error(`Docker: falha ao ${acao} (${r.status}): ${typeof r.corpo === "string" ? r.corpo : JSON.stringify(r.corpo)}`);
    return r.corpo;
  }

  private async listar(servico: string, replica?: boolean): Promise<any[]> {
    const rotulos = [`${ROTULO_SERVICO}=${servico}`, ...(replica === true ? [`${ROTULO_REPLICA}=true`] : [])];
    const filtro = encodeURIComponent(JSON.stringify({ label: rotulos, status: ["running"] }));
    const todos = (await this.exigir(await this.pedir("GET", `/containers/json?filters=${filtro}`), "listar containers")) as any[];
    return replica === false ? todos.filter((c) => c.Labels?.[ROTULO_REPLICA] !== "true") : todos;
  }

  async contarReplicas(servico: string): Promise<number> {
    return (await this.listar(servico, true)).length;
  }

  async criarReplica(servico: string): Promise<string> {
    const [base] = await this.listar(servico, false);
    if (!base) throw new Error(`Container base de "${servico}" não encontrado`);
    const info = await this.exigir(await this.pedir("GET", `/containers/${base.Id}/json`), "inspecionar o container base");
    const rede: string = this.redeFixa ?? Object.keys(info.NetworkSettings?.Networks ?? {})[0];
    if (!rede) throw new Error("Rede do container base não identificada");
    const nome = `${servico}-replica-${Date.now().toString(36)}`;
    const cfg = info.Config ?? {};
    const host = info.HostConfig ?? {};
    const criado = await this.exigir(
      await this.pedir("POST", `/containers/create?name=${encodeURIComponent(nome)}`, {
        Image: cfg.Image, Env: cfg.Env, Cmd: cfg.Cmd, Entrypoint: cfg.Entrypoint, WorkingDir: cfg.WorkingDir, User: cfg.User,
        ExposedPorts: cfg.ExposedPorts, Healthcheck: cfg.Healthcheck,
        Labels: { ...(cfg.Labels ?? {}), [ROTULO_REPLICA]: "true", "com.docker.compose.container-number": "99" },
        // Sem PortBindings: a porta do host já pertence ao container original. A réplica é alcançada pela rede (alias = nome do serviço).
        HostConfig: { RestartPolicy: host.RestartPolicy, LogConfig: host.LogConfig, Memory: host.Memory, NanoCpus: host.NanoCpus, NetworkMode: rede },
        NetworkingConfig: { EndpointsConfig: { [rede]: { Aliases: [servico] } } },
      }),
      "criar a réplica"
    );
    await this.exigir(await this.pedir("POST", `/containers/${criado.Id}/start`), "iniciar a réplica");
    return nome;
  }

  async removerReplica(servico: string): Promise<string | undefined> {
    const extras = (await this.listar(servico, true)).sort((a, b) => b.Created - a.Created);
    const alvo = extras[0];
    if (!alvo) return undefined;
    await this.exigir(await this.pedir("POST", `/containers/${alvo.Id}/stop?t=10`), "parar a réplica");
    await this.exigir(await this.pedir("DELETE", `/containers/${alvo.Id}?force=true`), "remover a réplica");
    return String(alvo.Names?.[0] ?? alvo.Id).replace(/^\//, "");
  }

  async tamanhoVolume(sufixo: string): Promise<number | undefined> {
    const df = await this.exigir(await this.pedir("GET", "/system/df"), "consultar o uso de disco");
    const volume = ((df.Volumes ?? []) as any[]).find((v) => String(v.Name).endsWith(sufixo));
    const tamanho = volume?.UsageData?.Size;
    return typeof tamanho === "number" && tamanho >= 0 ? tamanho : undefined;
  }
}
