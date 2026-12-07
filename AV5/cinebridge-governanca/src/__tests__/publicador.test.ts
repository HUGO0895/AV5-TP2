import { PublicadorConfiguracao } from "../publicador";
import { EXCHANGE_CONFIGURACAO } from "../observabilidade/configuracaoRemota";

describe("PublicadorConfiguracao", () => {
  it("declara o exchange fanout uma vez e publica a ordem com origem, horário e confirmação do broker", async () => {
    const publicadas: any[] = [];
    const exchanges: any[] = [];
    const canal = {
      assertExchange: async (...a: any[]) => { exchanges.push(a); },
      publish: (ex: string, rk: string, buf: Buffer, op: any) => { publicadas.push({ ex, rk, corpo: JSON.parse(buf.toString()), op }); return true; },
      waitForConfirms: async () => undefined,
    };
    const pub = new PublicadorConfiguracao({ canalPublicacao: async () => canal } as any);
    await pub.publicar({ tipo: "cache", ttlMs: 1000 });
    await pub.publicar({ tipo: "estrategia", estrategia: null });
    expect(exchanges).toEqual([[EXCHANGE_CONFIGURACAO, "fanout", { durable: true }]]);
    expect(publicadas[0]).toMatchObject({ ex: EXCHANGE_CONFIGURACAO, rk: "", corpo: { tipo: "cache", ttlMs: 1000, origem: "cinebridge-governanca" } });
    expect(new Date(publicadas[0].corpo.emitidoEm).getTime()).not.toBeNaN();
    expect(publicadas[0].op.contentType).toBe("application/json");
    expect(publicadas).toHaveLength(2);
  });
});
