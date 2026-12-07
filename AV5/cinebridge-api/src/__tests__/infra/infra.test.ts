import fastify from "fastify";
import { registrarSaude } from "../../infra/saude";
import { configBanco, portaHttp, urlRabbit } from "../../infra/config";

describe("health check e configuração", () => {
  it("/health: 200 com tudo up; 503 se qualquer dependência cair ou lançar erro", async () => {
    const montar = (...v: Array<() => any>) => { const a = fastify(); registrarSaude(a, "svc", v.map((f, i) => ({ nome: `d${i}`, verificar: f }))); return a; };
    const ok = await montar(() => true, async () => true).inject({ method: "GET", url: "/health" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ status: "ok", servico: "svc", dependencias: { d0: "up", d1: "up" } });
    const queda = await montar(() => true, () => false).inject({ method: "GET", url: "/health" });
    expect(queda.statusCode).toBe(503);
    expect(queda.json().dependencias).toEqual({ d0: "up", d1: "down" });
    expect((await montar(() => { throw new Error("x"); }).inject({ method: "GET", url: "/health" })).statusCode).toBe(503);
    expect((await montar().inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
  });

  it("variáveis de ambiente com padrões para rodar fora do Docker", () => {
    const antes = { ...process.env };
    for (const k of ["RABBITMQ_URL", "RABBITMQ_HOST", "RABBITMQ_USER", "RABBITMQ_PASS", "DB_HOST", "DB_PORT", "PORT"]) delete process.env[k];
    expect(urlRabbit()).toBe("amqp://guest:guest@localhost:5672");
    expect(configBanco(5433, "projetos_db")).toMatchObject({ host: "localhost", port: 5433, database: "projetos_db" });
    expect(portaHttp(3002)).toBe(3002);
    process.env.RABBITMQ_HOST = "cinebridge-mq"; process.env.RABBITMQ_PASS = "p@ss/1"; process.env.DB_PORT = "5432"; process.env.PORT = "4000";
    expect(urlRabbit()).toBe("amqp://guest:p%40ss%2F1@cinebridge-mq:5672");
    expect(configBanco(5433, "x").port).toBe(5432);
    expect(portaHttp(3002)).toBe(4000);
    process.env.RABBITMQ_URL = "amqp://a:b@h:1";
    expect(urlRabbit()).toBe("amqp://a:b@h:1");
    process.env = antes;
  });
});
