import http from "http";
import fs from "fs";
import os from "os";
import path from "path";
import Auditoria from "../auditoria";
import { ClienteDocker } from "../docker";
import { lerConfig } from "../infra/config";
import Motor from "../motor";
import { ClientePrometheus } from "../prometheus";
import { construirServidor } from "../servidor";
import Regra from "../regras/Regra";

beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

describe("ClientePrometheus", () => {
  const resposta = (corpo: unknown, ok = true) => (async () => ({ ok, status: ok ? 200 : 500, json: async () => corpo })) as unknown as typeof fetch;
  it("lê o valor instantâneo", async () => {
    expect(await new ClientePrometheus("http://p", resposta({ status: "success", data: { result: [{ value: [1, "2.5"] }] } })).consultar("up")).toBe(2.5);
  });
  it("sem resultado ou NaN: undefined", async () => {
    expect(await new ClientePrometheus("http://p", resposta({ status: "success", data: { result: [] } })).consultar("x")).toBeUndefined();
    expect(await new ClientePrometheus("http://p", resposta({ status: "success", data: { result: [{ value: [1, "NaN"] }] } })).consultar("x")).toBeUndefined();
  });
  it("erro HTTP vira exceção", async () => {
    await expect(new ClientePrometheus("http://p", resposta({}, false)).consultar("x")).rejects.toThrow("500");
  });
});

describe("Motor", () => {
  it("uma regra que falha não impede as demais e respeita a cadência", async () => {
    const chamadas: string[] = [];
    let t = 0;
    const falha: Regra = { nome: "falha", avaliar: async () => { throw new Error("boom"); } };
    const ok: Regra = { nome: "ok", avaliar: async () => { chamadas.push("ok"); } };
    const lenta: Regra = { nome: "lenta", cadenciaMs: 1000, avaliar: async () => { chamadas.push("lenta"); } };
    const motor = new Motor([falha, ok, lenta], 10, () => t);
    await motor.ciclo();
    await motor.ciclo();
    t = 2000;
    await motor.ciclo();
    expect(chamadas).toEqual(["ok", "lenta", "ok", "ok", "lenta"]);
  });
});

describe("Auditoria e servidor", () => {
  it("guarda em memória, limita o tamanho e grava em arquivo", () => {
    const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "aud-")), "sub", "a.jsonl");
    const a = new Auditoria(arq, 2);
    a.registrar("r", "a1", "m");
    a.registrar("r", "a2", "m");
    a.registrar("r", "a3", "m");
    expect(a.recentes().map((x) => x.acao)).toEqual(["a3", "a2"]);
    expect(fs.readFileSync(arq, "utf8").trim().split("\n")).toHaveLength(3);
  });

  it("GET /auditoria, /estado, /health e /metrics", async () => {
    const a = new Auditoria();
    a.registrar("cache", "ajustar_cache", "teste");
    const app = construirServidor(a, () => ({ ok: 1 }), [], { logger: false });
    expect((await app.inject("/auditoria")).json()[0]).toMatchObject({ regra: "cache" });
    expect((await app.inject("/estado")).json()).toEqual({ ok: 1 });
    expect((await app.inject("/health")).statusCode).toBe(200);
    const m = await app.inject("/metrics");
    expect(m.body).toContain("cinebridge_governanca_acoes_total");
    await app.close();
  });
});

describe("lerConfig", () => {
  it("usa os valores da atividade por padrão (2 s / 5 min, 30% / 80%, 70% / 10 min / 30%)", () => {
    const c = lerConfig();
    expect(c.estrategia).toMatchObject({ limiteSegundos: 2, janelaMs: 300_000 });
    expect(c.cache).toMatchObject({ acertoBaixo: 0.3, acertoAlto: 0.8 });
    expect(c.escalonamento).toMatchObject({ cpuAlta: 70, cpuBaixa: 30, janelaAltaMs: 600_000 });
  });
  it("variáveis de ambiente sobrescrevem", () => {
    process.env.LATENCIA_LIMITE_S = "3";
    expect(lerConfig().estrategia.limiteSegundos).toBe(3);
    delete process.env.LATENCIA_LIMITE_S;
  });
});

/** Docker falso escutando num socket Unix (no Windows, por pipe nomeado, o teste de socket é ignorado). */
const descreve = process.platform === "win32" ? describe.skip : describe;
descreve("ClienteDocker (API do Docker simulada em socket Unix)", () => {
  let servidor: http.Server;
  let socket: string;
  const chamadas: string[] = [];
  const base = { Id: "abc123", Created: 1, Names: ["/api-1"], Labels: { "com.docker.compose.service": "svc" } };
  const extra = { Id: "rep1", Created: 5, Names: ["/svc-replica-x"], Labels: { "com.docker.compose.service": "svc", "cinebridge.replica": "true" } };
  let criado: any;

  beforeAll((done) => {
    socket = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dk-")), "docker.sock");
    servidor = http.createServer((req, res) => {
      const partes: Buffer[] = [];
      req.on("data", (c) => partes.push(c));
      req.on("end", () => {
        const url = decodeURIComponent(req.url ?? "");
        chamadas.push(`${req.method} ${url.split("?")[0]}`);
        const json = (c: unknown, s = 200) => { res.statusCode = s; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(c)); };
        if (url.startsWith("/v1.41/containers/json")) return json(url.includes("cinebridge.replica=true") ? [extra] : [base, extra]);
        if (url.endsWith("/containers/abc123/json")) return json({ Config: { Image: "img", Env: ["A=1"], Labels: base.Labels }, HostConfig: { RestartPolicy: { Name: "unless-stopped" }, PortBindings: { "3000/tcp": [{ HostPort: "3000" }] } }, NetworkSettings: { Networks: { "av4_cinebridge-net": {} } } });
        if (url.startsWith("/v1.41/containers/create")) { criado = JSON.parse(Buffer.concat(partes).toString()); return json({ Id: "novo1" }, 201); }
        if (url.endsWith("/start") || url.includes("/stop") || req.method === "DELETE") return json({}, 204);
        if (url === "/v1.41/system/df") return json({ Volumes: [{ Name: "av4_loki-data", UsageData: { Size: 1234 } }, { Name: "outro", UsageData: { Size: -1 } }] });
        json({ message: "?" }, 404);
      });
    }).listen(socket, done);
  });
  afterAll((done) => { servidor.close(done); });

  it("cria réplica sem portas publicadas, na mesma rede e com o nome do serviço como alias", async () => {
    const nome = await new ClienteDocker(socket).criarReplica("svc");
    expect(nome).toMatch(/^svc-replica-/);
    expect(criado.HostConfig.PortBindings).toBeUndefined();
    expect(criado.HostConfig.NetworkMode).toBe("av4_cinebridge-net");
    expect(criado.NetworkingConfig.EndpointsConfig["av4_cinebridge-net"].Aliases).toEqual(["svc"]);
    expect(criado.Labels["cinebridge.replica"]).toBe("true");
    expect(chamadas).toContain("POST /v1.41/containers/novo1/start");
  });

  it("conta e remove só as réplicas criadas pela governança", async () => {
    const c = new ClienteDocker(socket);
    expect(await c.contarReplicas("svc")).toBe(1);
    expect(await c.removerReplica("svc")).toBe("svc-replica-x");
    expect(chamadas).toContain("DELETE /v1.41/containers/rep1");
  });

  it("lê o tamanho de volumes pelo sufixo do nome", async () => {
    const c = new ClienteDocker(socket);
    expect(await c.tamanhoVolume("loki-data")).toBe(1234);
    expect(await c.tamanhoVolume("inexistente")).toBeUndefined();
  });

  it("socket inexistente rejeita a chamada (a regra registra a falha e segue)", async () => {
    await expect(new ClienteDocker(path.join(os.tmpdir(), "nao-existe.sock")).contarReplicas("svc")).rejects.toThrow();
  });
});
