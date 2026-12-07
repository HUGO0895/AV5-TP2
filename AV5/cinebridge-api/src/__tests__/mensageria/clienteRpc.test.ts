import PublicadorFila from "../../mensageria/PublicadorFila";
import { ClienteRPC } from "../../mensageria/RPC";
import { FILAS, opcoesDaFila } from "../../mensageria/filas";
import { ErroRemoto, ErroServicoIndisponivel } from "../../erros";
import { BrokerFalso } from "../../helpers/brokerFalso";

/** Simula o outro serviço: consome a fila e responde na fila indicada em replyTo. */
async function servidorFalso(broker: BrokerFalso, fila: string, resposta: (req: any) => unknown) {
  const canal = broker.canal();
  await canal.assertQueue(fila, { durable: true });
  await canal.consume(fila, (msg: any) => {
    const { replyTo, correlationId } = msg.properties;
    canal.sendToQueue(replyTo, Buffer.from(JSON.stringify(resposta(JSON.parse(msg.content.toString())))), { correlationId });
  });
}

describe("ClienteRPC (cinebridge-api)", () => {
  let broker: BrokerFalso;
  let publicador: PublicadorFila;
  let cliente: ClienteRPC;
  beforeEach(() => {
    broker = new BrokerFalso();
    publicador = new PublicadorFila(broker.conexao());
    cliente = new ClienteRPC(broker.conexao(), publicador, 200);
  });

  it("publica na fila, recebe na fila de retorno única e a remove depois", async () => {
    await servidorFalso(broker, FILAS.CONSULTA_PROFISSIONAIS, (req) => ({ ok: true, dados: { eco: req } }));
    expect(await cliente.chamar(FILAS.CONSULTA_PROFISSIONAIS, { a: 1 })).toEqual({ eco: { a: 1 } });
    expect([...broker.filas.keys()].filter((f) => f.startsWith("retorno."))).toEqual([]);
  });

  it("usa uma fila de retorno diferente a cada chamada", async () => {
    const usadas: string[] = [];
    await servidorFalso(broker, "q", () => ({ ok: true, dados: 1 }));
    const original = publicador.publicar.bind(publicador);
    jest.spyOn(publicador, "publicar").mockImplementation(async (f, m, o) => { usadas.push(o!.replyTo!); return original(f, m, o); });
    await Promise.all([cliente.chamar("q", {}), cliente.chamar("q", {})]);
    expect(new Set(usadas).size).toBe(2);
    usadas.forEach((u) => expect(u).toMatch(/^retorno\.[0-9a-f-]{36}$/));
  });

  it("erro reportado pelo outro serviço vira ErroRemoto (502)", async () => {
    await servidorFalso(broker, "q", () => ({ ok: false, erro: "banco fora do ar" }));
    await expect(cliente.chamar("q", {})).rejects.toThrow(new ErroRemoto("banco fora do ar"));
    await expect(cliente.chamar("q", {})).rejects.toMatchObject({ codigoHttp: 502 });
  });

  it("sem resposta, estoura o timeout (503) e a requisição expira junto", async () => {
    const spy = jest.spyOn(publicador, "publicar");
    await expect(cliente.chamar("ninguem", {}, 25)).rejects.toBeInstanceOf(ErroServicoIndisponivel);
    expect(spy.mock.calls[0][2]).toMatchObject({ expiration: "25" });
  });

  it("filas são duráveis; a de evento ganha dead-letter queue e é declarada uma vez", async () => {
    await publicador.publicar(FILAS.EVENTOS_RECOMENDACAO, {});
    await publicador.publicar(FILAS.EVENTOS_RECOMENDACAO, {});
    expect(broker.declaracoes).toEqual(["eventos-recomendacao.dlq", "eventos-recomendacao"]);
    expect(opcoesDaFila(FILAS.EVENTOS_RECOMENDACAO)).toMatchObject({ durable: true, arguments: { "x-dead-letter-routing-key": "eventos-recomendacao.dlq" } });
    expect(opcoesDaFila(FILAS.CONSULTA_PROFISSIONAIS)).toEqual({ durable: true });
  });
});
