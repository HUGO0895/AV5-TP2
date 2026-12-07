import { ErroNegocio } from "../erros";
import { profissionaisSeed, projetosSeed } from "../persistencia/dadosSeed";
import { construirServidor } from "../servidor";
import ServicoProfissionais, { paraDTO } from "../ServicoProfissionais";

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
describe("cinebridge-profissionais", () => {
  const entidade = (id: number) => ({
    id, nome: "Ana", disponibilidadeInicio: new Date("2026-01-01"), disponibilidadeFinal: new Date("2026-12-01"), precoMedio: 4000,
    competencias: [{ competencia: { nome: "Direção" }, nivel: 5 }],
    avaliacao: [{ notaDoProfissional: 4, comentario: "ok", data: new Date("2026-02-01"), papel: "DIRETOR", projetoId: 2, projetoGenero: "DRAMA", projetoDuracaoMin: 90, projetoOrcamento: 1000, projetoPrazo: new Date("2026-03-01"), projetoTipo: "FICÇÃO" }],
  });

  it("paraDTO converte a entidade no formato JSON da fila (datas em ISO, projeto avaliado embutido)", () => {
    const dto = paraDTO(entidade(1) as any);
    expect(dto).toMatchObject({ id: "1", nome: "Ana", precoMedio: 4000, competencias: [{ nome: "Direção", nivel: 5 }] });
    expect(dto.disponibilidade.inicio).toBe("2026-01-01T00:00:00.000Z");
    expect(dto.avaliacoes[0]).toMatchObject({ papel: "DIRETOR", projeto: { id: "2", genero: "DRAMA", tipo: "FICÇÃO" } });
    expect(() => JSON.stringify(dto)).not.toThrow();
  });

  const montar = () => {
    const profissionais = { ...repoFalso<any>(), find: jest.fn(async () => [entidade(1) as any, entidade(2) as any]) };
    const comps = repoFalso<any>();
    const servico = new ServicoProfissionais(profissionais as any, comps as any);
    return { servico, profissionais, comps };
  };

  it("consultar atende a fila (todos ou por ids) e buscar devolve undefined se não existir", async () => {
    const { servico } = montar();
    expect(await servico.consultar()).toHaveLength(2);
    expect((await servico.consultar({ ids: ["2"] })).map((p) => p.id)).toEqual(["2"]);
    expect((await servico.consultar({ ids: ["1"] }))[0].nome).toBe("Ana");
    expect(await servico.buscar("99")).toBeUndefined();
  });

  it("cadastrar cria competências novas, vincula nível e rejeita intervalo inválido", async () => {
    const { servico, profissionais, comps } = montar();
    const novo = { nome: "Zé", disponibilidadeInicio: "2026-01-01T00:00:00Z", disponibilidadeFinal: "2026-06-01T00:00:00Z", precoMedio: 3000, competencias: [{ nome: "Som", nivel: 3 }] };
    await servico.cadastrar(novo);
    expect([...comps.dados.values()].map((c) => c.nome)).toEqual(["Som"]);
    expect([...profissionais.dados.values()][0].competencias[0].nivel).toBe(3);
    await expect(servico.cadastrar({ ...novo, disponibilidadeFinal: "2025-01-01T00:00:00Z" })).rejects.toBeInstanceOf(ErroNegocio);
  });

  it("HTTP: GET lista, GET 404, POST 201 e 400 de validação", async () => {
    const { servico } = montar();
    jest.spyOn(servico, "cadastrar").mockResolvedValue({ id: "9" } as any);
    const a = construirServidor(servico, [], { logger: false });
    expect((await a.inject({ method: "GET", url: "/profissionais" })).json()).toHaveLength(2);
    expect((await a.inject({ method: "GET", url: "/profissionais/77" })).statusCode).toBe(404);
    const corpo = { nome: "Zé", disponibilidadeInicio: "2026-01-01T00:00:00Z", disponibilidadeFinal: "2026-06-01T00:00:00Z", precoMedio: 3000, competencias: [{ nome: "Som", nivel: 3 }] };
    expect((await a.inject({ method: "POST", url: "/profissionais", payload: corpo })).statusCode).toBe(201);
    expect((await a.inject({ method: "POST", url: "/profissionais", payload: { nome: "x" } })).statusCode).toBe(400);
  });
});


describe("seed de demonstração", () => {
  it("é determinístico e cada avaliação cita um projeto existente (ids 1..10)", () => {
    const ids = new Set(projetosSeed().map((p) => p.id));
    const profs = profissionaisSeed();
    expect(ids.size).toBe(10);
    expect(profs).toHaveLength(32);
    expect(profs.every((p) => p.avaliacoes.length === 5 && p.avaliacoes.every((a) => ids.has(a.projetoId) && a.nota >= 1 && a.nota <= 5))).toBe(true);
    expect(profissionaisSeed()).toEqual(profs);
  });
});
