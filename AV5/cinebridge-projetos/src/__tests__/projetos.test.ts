import { ErroNegocio } from "../erros";
import { EventoIntegracao } from "../mensageria/dto";
import { construirServidor } from "../servidor";
import ServicoProjetos, { EVENTOS_PROJETO } from "../ServicoProjetos";
import { projetosSeed } from "../persistencia/dadosSeed";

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

describe("ServicoProjetos", () => {
  const montar = () => {
    const eventos: EventoIntegracao[] = [];
    const publicador = { publicar: jest.fn(async (e: EventoIntegracao) => { eventos.push(e); }) };
    const repo = repoFalso<any>();
    return { servico: new ServicoProjetos(repo as any, publicador), eventos, publicador, repo };
  };

  it("criar grava e publica PROJETO_CRIADO; duplicado é erro de negócio", async () => {
    const { servico, eventos } = montar();
    const p = await servico.criar(projetoDto());
    expect(p.id).toBe(5);
    expect(eventos.map((e) => e.tipo)).toEqual([EVENTOS_PROJETO.CRIADO]);
    expect(eventos[0].dados).toMatchObject({ projetoId: 5, status: "EM_ANDAMENTO" });
    await expect(servico.criar(projetoDto())).rejects.toBeInstanceOf(ErroNegocio);
  });

  it("registrar é idempotente: cria na primeira vez, atualiza nas seguintes", async () => {
    const { servico, eventos } = montar();
    await servico.registrar(projetoDto());
    await servico.registrar(projetoDto({ orcamento: 250000 }));
    expect(eventos.map((e) => e.tipo)).toEqual([EVENTOS_PROJETO.CRIADO, EVENTOS_PROJETO.ATUALIZADO]);
    expect((await servico.buscar(5))!.orcamento).toBe(250000);
    expect(await servico.listar()).toHaveLength(1);
  });

  it("finalizar muda o status, publica o evento e bloqueia novas alterações", async () => {
    const { servico, eventos } = montar();
    await servico.criar(projetoDto());
    const f = await servico.finalizar(5);
    expect(f.status).toBe("FINALIZADO");
    expect(eventos[1].tipo).toBe(EVENTOS_PROJETO.FINALIZADO);
    await expect(servico.finalizar(5)).rejects.toBeInstanceOf(ErroNegocio);
    await expect(servico.atualizar(5, { orcamento: 1 })).rejects.toBeInstanceOf(ErroNegocio);
    await expect(servico.finalizar(999)).rejects.toThrow("não encontrado");
  });

  it("falha ao publicar o evento não desfaz o projeto já gravado", async () => {
    const { servico, publicador, repo } = montar();
    publicador.publicar.mockRejectedValue(new Error("broker fora"));
    await expect(servico.criar(projetoDto())).resolves.toMatchObject({ id: 5 });
    expect(repo.dados.has(5)).toBe(true);
  });
});

describe("API HTTP do cinebridge-projetos", () => {
  const app = () => {
    const repo = repoFalso<any>();
    const servico = new ServicoProjetos(repo as any, { publicar: async () => {} });
    return construirServidor(servico, [], { logger: false });
  };
  it("POST 201, GET 200/404, PUT, finalizar, validação 400 e regra de negócio 422", async () => {
    const a = app();
    const post = (url: string, payload: any, method: any = "POST") => a.inject({ method, url, payload });
    expect((await post("/projetos", projetoDto())).statusCode).toBe(201);
    expect((await a.inject({ method: "GET", url: "/projetos/5" })).json().orcamento).toBe(100000);
    expect((await a.inject({ method: "GET", url: "/projetos/77" })).statusCode).toBe(404);
    expect((await a.inject({ method: "GET", url: "/projetos" })).json()).toHaveLength(1);
    expect((await post("/projetos/5", { orcamento: 5 }, "PUT")).json().orcamento).toBe(5);
    expect((await post("/projetos", { id: 6 })).statusCode).toBe(400);
    expect((await post("/projetos", projetoDto())).statusCode).toBe(422);
    expect((await post("/projetos/5/finalizar", undefined)).json().status).toBe("FINALIZADO");
    expect((await post("/projetos/5/finalizar", undefined)).statusCode).toBe(422);
  });
});


describe("seed de demonstração", () => {
  it("gera 10 projetos com ids 1..10 e valores válidos", () => {
    const p = projetosSeed();
    expect(p.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(p.every((x) => x.orcamento > 0 && x.duracaoMin > 0)).toBe(true);
  });
});
