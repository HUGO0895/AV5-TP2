import { montarProjeto } from "../../controller/recomendacaoController";
import { criarEstrategia } from "../../Strategy/StrategyFactory";
import { poolPequeno } from "../../helpers/pool";
import ServiceRecomendacao from "../../servico/ServiceRecomendacao";
import SistemaRecomendacao from "../../SistemaRecomendacao/SistemaRecomendacao";
import { Papel } from "../../Equipe/Enum/papel";

const corpo = {
  id: 1, genero: "DRAMA" as any, tipo: "FICÇÃO" as any, duracaoMin: 90, orcamento: 300000, prazo: "2026-06-01T00:00:00.000Z",
  competencias: { DIRETOR: [{ nome: "Direção", nivel: 5 }], EDITOR: [{ nome: "Edição", nivel: 5 }], SONOPLASTA: [{ nome: "Som", nivel: 5 }] },
  estrategia: "similiaridadecosseno",
};
const estrategia = () => criarEstrategia(corpo.estrategia, undefined);
const montar = (dep: any) => new ServiceRecomendacao({ buscarTodos: async () => poolPequeno() }, new SistemaRecomendacao([]), {}, dep);

describe("ServiceRecomendacao: registro do projeto e histórico (microsserviços)", () => {
  beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

  it("sem dependências extras o resultado não traz as flags (compatível com o monólito)", async () => {
    const r = await montar({}).recomendar(montarProjeto(corpo), estrategia());
    expect(r.projetoRegistrado).toBeUndefined();
    expect(r.persistida).toBeUndefined();
  });

  it("registra o projeto e grava o histórico da recomendação", async () => {
    const registroProjeto = { registrar: jest.fn().mockResolvedValue(undefined) };
    const historico = { registrar: jest.fn().mockResolvedValue(undefined) };
    const r = await montar({ registroProjeto, historico }).recomendar(montarProjeto(corpo), estrategia());
    expect(r).toMatchObject({ projetoRegistrado: true, persistida: true, degradado: false });
    expect(registroProjeto.registrar).toHaveBeenCalledTimes(1);
    expect(historico.registrar.mock.calls[0][0]).toMatchObject({ projetoId: "1", operacao: "RECOMENDACAO", estrategia: "similiaridadecosseno" });
  });

  it("se o serviço de projetos ou o banco falharem, a recomendação sai mesmo assim e as flags avisam", async () => {
    const registroProjeto = { registrar: jest.fn().mockRejectedValue(new Error("projetos fora")) };
    const historico = { registrar: jest.fn().mockRejectedValue(new Error("db fora")) };
    const r = await montar({ registroProjeto, historico }).recomendar(montarProjeto(corpo), estrategia());
    expect(r.equipe.membrosEquipe).toHaveLength(3);
    expect(r).toMatchObject({ projetoRegistrado: false, persistida: false });
  });

  it("substituição e resposta de convite entram no histórico com a operação certa (sem re-registrar o projeto)", async () => {
    const registroProjeto = { registrar: jest.fn().mockResolvedValue(undefined) };
    const historico = { registrar: jest.fn().mockResolvedValue(undefined) };
    const s = montar({ registroProjeto, historico });
    const equipe = { DIRETOR: { profissionalId: 1 }, EDITOR: { profissionalId: 3 }, SONOPLASTA: { profissionalId: 4 } };
    await s.substituir(montarProjeto(corpo), estrategia(), equipe, Papel.EDITOR);
    await s.responderConvite(montarProjeto(corpo), estrategia(), equipe, Papel.DIRETOR, true);
    await s.responderConvite(montarProjeto(corpo), estrategia(), equipe, Papel.DIRETOR, false);
    expect(historico.registrar.mock.calls.map((c) => c[0].operacao)).toEqual(["SUBSTITUICAO", "CONVITE_ACEITO", "CONVITE_RECUSADO"]);
    expect(registroProjeto.registrar).not.toHaveBeenCalled();
  });
});
