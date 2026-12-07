import { consumirFila } from "../mensageria/Consumidor";
import { FILAS, opcoesDaFila } from "../mensageria/filas";
import { BrokerFalso, aguardarTick } from "../helpers/brokerFalso";

describe("consumirFila (cinebridge-notificacoes)", () => {
  beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

  it("declara fila e dead-letter queue, confirma (ack) o que processa e rejeita sem requeue o que falha", async () => {
    const broker = new BrokerFalso();
    let falhar = false;
    await consumirFila(broker.conexao(), FILAS.EVENTOS_PROJETOS, async () => { if (falhar) throw new Error("x"); });
    expect(broker.declaracoes).toEqual(["eventos-projetos.dlq", "eventos-projetos"]);
    const canal = broker.canal();
    canal.sendToQueue(FILAS.EVENTOS_PROJETOS, Buffer.from('{"a":1}'), {});
    await aguardarTick();
    falhar = true;
    canal.sendToQueue(FILAS.EVENTOS_PROJETOS, Buffer.from('{"a":2}'), {});
    canal.sendToQueue(FILAS.EVENTOS_PROJETOS, Buffer.from("isto não é json"), {});
    await aguardarTick();
    expect(broker.acks).toHaveLength(1);
    expect(broker.nacks).toHaveLength(2);
    expect(broker.nacks.every((n) => n.requeue === false)).toBe(true);
  });

  it("as duas filas de evento têm dead-letter configurada", () => {
    for (const f of Object.values(FILAS)) {
      expect(opcoesDaFila(f)).toMatchObject({ durable: true, arguments: { "x-dead-letter-routing-key": f + ".dlq" } });
    }
  });
});
