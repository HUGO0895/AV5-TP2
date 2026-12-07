import { FILAS } from "../mensageria/filas";
import { responderRPC } from "../mensageria/RPC";
import { BrokerFalso, aguardarTick } from "../helpers/brokerFalso";

/** Simula a cinebridge-api: cria a fila de retorno, envia a requisição com replyTo/correlationId e captura a resposta. */
async function chamar(broker: BrokerFalso, requisicao: unknown, replyTo: string | undefined = "retorno.abc") {
  const canal = broker.canal();
  const respostas: any[] = [];
  if (replyTo) {
    await canal.assertQueue(replyTo, {});
    await canal.consume(replyTo, (m: any) => respostas.push({ corpo: JSON.parse(m.content.toString()), props: m.properties }));
  }
  canal.sendToQueue(FILAS.CONSULTA_PROFISSIONAIS, Buffer.from(JSON.stringify(requisicao)), { replyTo, correlationId: replyTo ? "id-1" : undefined });
  await aguardarTick();
  return respostas;
}

describe("cinebridge-profissionais: servidor RPC", () => {
  beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

  it("responde na fila de retorno com o mesmo correlationId e confirma (ack) a mensagem", async () => {
    const broker = new BrokerFalso();
    await responderRPC(broker.conexao(), FILAS.CONSULTA_PROFISSIONAIS, async (req) => ({ recebido: req }));
    const [r] = await chamar(broker, { x: 1 });
    expect(r.corpo).toEqual({ ok: true, dados: { recebido: { x: 1 } } });
    expect(r.props.correlationId).toBe("id-1");
    expect(broker.acks).toHaveLength(1);
    expect(broker.nacks).toHaveLength(0);
  });

  it("erro no manipulador volta como { ok: false, erro } e a mensagem é confirmada (não fica em loop)", async () => {
    const broker = new BrokerFalso();
    await responderRPC(broker.conexao(), FILAS.CONSULTA_PROFISSIONAIS, async () => { throw new Error("falhou"); });
    const [r] = await chamar(broker, {});
    expect(r.corpo).toEqual({ ok: false, erro: "falhou" });
    expect(broker.acks).toHaveLength(1);
  });

  it("a fila é declarada durável e requisição sem replyTo é apenas confirmada", async () => {
    const broker = new BrokerFalso();
    await responderRPC(broker.conexao(), FILAS.CONSULTA_PROFISSIONAIS, async () => 1);
    expect(broker.fila(FILAS.CONSULTA_PROFISSIONAIS).opcoes).toEqual({ durable: true });
    await chamar(broker, {}, undefined);
    expect(broker.acks).toHaveLength(1);
  });

  it("se a resposta não puder ser enviada, rejeita sem reenfileirar", async () => {
    const broker = new BrokerFalso();
    const conexao: any = broker.conexao();
    const canalPub = await conexao.canalPublicacao();
    jest.spyOn(canalPub, "sendToQueue").mockImplementation(((_f: string, _b: Buffer, _o: any, cb: (e: Error) => void) => cb(new Error("canal fechado"))) as any);
    await responderRPC(conexao, FILAS.CONSULTA_PROFISSIONAIS, async () => 1);
    const canal = broker.canal();
    await canal.assertQueue("retorno.abc", {});
    canal.sendToQueue(FILAS.CONSULTA_PROFISSIONAIS, Buffer.from("{}"), { replyTo: "retorno.abc", correlationId: "x" });
    await aguardarTick();
    expect(broker.nacks).toHaveLength(1);
    expect(broker.nacks[0].requeue).toBe(false);
  });
});
