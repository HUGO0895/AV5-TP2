import { EventoIntegracao } from "../mensageria/dto";
import { construirServidor } from "../servidor";
import { DespachanteEventos, NotificadorEmail, NotificadorInterno, destinatarios } from "../Observadores";

beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

/** Repositório em memória com a fatia da API do TypeORM que os serviços usam. */
function repoFalso<T extends { id: number }>() {
  const dados = new Map<number, any>();
  let seq = 0;
  return {
    dados,
    create: (x: any) => ({ ...x }),
    findOneBy: async (w: any) => dados.get(w.id) ?? (w.nome ? [...dados.values()].find((d) => d.nome === w.nome) ?? null : null),
    find: async (o?: any) => [...dados.values()].slice(0, o?.take),
    save: async (x: any) => { const v = { criadoEm: new Date(), atualizadoEm: new Date(), ...x, id: x.id ?? ++seq }; dados.set(v.id, v); return v; },
  };
}
const projetoDto = (extra: any = {}) => ({ id: 5, genero: "DRAMA", tipo: "FICÇÃO", duracaoMin: 90, orcamento: 100000, prazo: "2026-08-01T00:00:00.000Z", estrategia: "x", ...extra });

describe("cinebridge-notificacoes", () => {
  const evento = (dados: any): EventoIntegracao => ({ id: "e1", tipo: "Recomendação de Equipe", origem: "api", ocorridoEm: new Date().toISOString(), dados });
  const repo = () => repoFalso<any>();

  it("Observer: um e-mail e uma mensagem interna por membro da equipe", async () => {
    const r = repo();
    const d = new DespachanteEventos([new NotificadorEmail(r as any)]);
    d.adicionar(new NotificadorInterno(r as any));
    await d.despachar(evento({ projetoId: "1", membros: [{ nome: "Ana" }, { nome: "Beto" }] }));
    const todos = [...r.dados.values()];
    expect(todos).toHaveLength(4);
    expect(todos.filter((n) => n.canal === "EMAIL").map((n) => n.destinatario)).toEqual(["Ana", "Beto"]);
    expect(todos.filter((n) => n.canal === "INTERNA")).toHaveLength(2);
    expect(todos[0]).toMatchObject({ eventoId: "e1", tipoEvento: "Recomendação de Equipe" });
  });

  it("evento de projeto (sem membros) vai para o produtor", () => {
    expect(destinatarios(evento({ projetoId: 3 }))).toEqual(["Produtor do projeto"]);
  });

  it("GET /notificacoes lista e valida o limite", async () => {
    const r = repo();
    await new NotificadorEmail(r as any).atualizar(evento({ projetoId: 1 }));
    const a = construirServidor(r as any, [], { logger: false });
    expect((await a.inject({ method: "GET", url: "/notificacoes?limite=10" })).json()).toHaveLength(1);
    expect((await a.inject({ method: "GET", url: "/notificacoes?limite=0" })).statusCode).toBe(400);
  });
});


describe("métricas de entrega por canal", () => {
  it("conta entregas por canal e falhas quando o repositório não consegue salvar", async () => {
    const { NotificadorEmail, NotificadorInterno } = await import("../Observadores");
    const { registro } = await import("../observabilidade/metricas");
    jest.spyOn(console, "log").mockImplementation(() => {});
    const evento: any = { id: "e1", tipo: "PROJETO_CRIADO", origem: "t", ocorridoEm: new Date().toISOString(), dados: { projetoId: 1 } };
    const ok: any = { create: (x: any) => x, save: async (x: any) => ({ id: 1, ...x }), find: async () => [] };
    await new NotificadorEmail(ok).atualizar(evento);
    const falho: any = { create: (x: any) => x, save: async () => { throw new Error("banco"); }, find: async () => [] };
    await expect(new NotificadorInterno(falho).atualizar(evento)).rejects.toThrow("banco");
    const texto = await registro.metrics();
    expect(texto).toContain('cinebridge_notificacoes_entregues_total{canal="EMAIL",tipo_evento="PROJETO_CRIADO"} 1');
    expect(texto).toContain('cinebridge_notificacoes_falhas_total{canal="INTERNA"} 1');
    jest.restoreAllMocks();
  });
});
