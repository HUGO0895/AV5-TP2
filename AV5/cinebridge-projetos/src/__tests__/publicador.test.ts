import { FILAS, opcoesDaFila } from "../mensageria/filas";
import PublicadorFila from "../mensageria/PublicadorFila";
import { BrokerFalso, aguardarTick } from "../helpers/brokerFalso";

describe("PublicadorFila (cinebridge-projetos)", () => {
  it("publica mensagem persistente em fila durável com dead-letter queue, declarando uma só vez", async () => {
    const broker = new BrokerFalso();
    const conexao: any = broker.conexao();
    const canalPub = await conexao.canalPublicacao();
    const envio = jest.spyOn(canalPub, "sendToQueue");
    const pub = new PublicadorFila(conexao);
    await pub.publicar(FILAS.EVENTOS_PROJETOS, { a: 1 });
    await pub.publicar(FILAS.EVENTOS_PROJETOS, { a: 2 });
    expect(broker.declaracoes).toEqual(["eventos-projetos.dlq", "eventos-projetos"]);
    expect(envio.mock.calls[0][2]).toMatchObject({ persistent: true, contentType: "application/json" });
    expect(JSON.parse((envio.mock.calls[0] as any[])[1].toString())).toEqual({ a: 1 });
    await aguardarTick();
  });

  it("falha de confirmação do broker rejeita a promessa", async () => {
    const broker = new BrokerFalso();
    const conexao: any = broker.conexao();
    const canalPub = await conexao.canalPublicacao();
    jest.spyOn(canalPub, "sendToQueue").mockImplementation(((_f: string, _b: Buffer, _o: any, cb: (e: Error) => void) => cb(new Error("nack"))) as any);
    await expect(new PublicadorFila(conexao).publicar(FILAS.EVENTOS_PROJETOS, {})).rejects.toThrow("nack");
  });

  it("só a fila de evento tem dead-letter; a de consulta é apenas durável", () => {
    expect(opcoesDaFila(FILAS.EVENTOS_PROJETOS)).toMatchObject({ durable: true, arguments: { "x-dead-letter-routing-key": "eventos-projetos.dlq" } });
    expect(opcoesDaFila(FILAS.CONSULTA_PROJETOS)).toEqual({ durable: true });
  });
});
