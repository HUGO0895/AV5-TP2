import { deProfissionalDTO, paraProjetoRegistroDTO } from "../../mensageria/dto";
import { paraProfissionalDTO } from "../../helpers/profissionalDto";
import { poolPequeno } from "../../helpers/pool";
import { novaCompetencia, novoProjeto } from "../../helpers/factories";
import { Papel } from "../../Equipe/Enum/papel";
import ProjetoDocumentario from "../../Projetos/Modelo/ProjetoDocumentario";
import { Genero } from "../../Projetos/Enum/TipoGenero";
import ProfissionalProviderMQ from "../../integracao/ProfissionalProviderMQ";
import RegistroProjetoMQ from "../../integracao/RegistroProjetoMQ";
import BarramentoRabbitMQ from "../../integracao/BarramentoRabbitMQ";
import HistoricoRecomendacaoTypeorm from "../../persistencia/HistoricoRecomendacaoTypeorm";
import EventoRecomendacao from "../../Observer/EventoRecomendacao";
import Equipe from "../../Equipe/Modelo/equipe";
import MembroEquipe from "../../Equipe/Modelo/membroEquipe";
import { FILAS } from "../../mensageria/filas";

beforeAll(() => { jest.spyOn(console, "log").mockImplementation(() => {}); });

describe("DTOs trafegados pelo RabbitMQ", () => {
  it("profissional sobrevive ao ciclo domínio -> JSON -> domínio (datas, avaliações, projeto avaliado)", () => {
    const original = poolPequeno()[4];
    original.avaliacoes[0].ProjetoAvaliador = novoProjeto({ id: "7", orcamento: 5000 });
    const volta = deProfissionalDTO(JSON.parse(JSON.stringify(paraProfissionalDTO(original))));
    expect(volta.getId()).toBe("5");
    expect(volta.nome).toBe("Edu");
    expect(volta.competencias.map((c) => [c.nome, c.nivel])).toEqual([["Edição", 4], ["Direção", 1]]);
    expect(volta.disponibiliade.inicio).toBeInstanceOf(Date);
    expect(volta.avaliacoes[0].papel).toBe(Papel.EDITOR);
    expect(volta.avaliacoes[0].ProjetoAvaliador.getId()).toBe("7");
    expect(volta.avaliacoes[0].ProjetoAvaliador.orcamento).toBe(5000);
  });

  it("projeto vira objeto JSON puro (Map -> objeto) e leva os atributos próprios do tipo em detalhes", () => {
    const p = new ProjetoDocumentario("3", Genero.DRAMA, 80, 90000, new Date("2026-05-01"), new Map([[Papel.DIRETOR, [novaCompetencia("Direção", 5)]]]), undefined, "similiaridadecosseno", new Map([[Papel.DIRETOR, 2]]), "Amazônia", ["A", "B"]);
    const dto = paraProjetoRegistroDTO(p);
    expect(dto).toMatchObject({ id: 3, tipo: "DOCUMENTARIO", estrategia: "similiaridadecosseno", competencias: { DIRETOR: [{ nome: "Direção", nivel: 5 }] }, pesos: { DIRETOR: 2 } });
    expect(dto.detalhes).toEqual({ tema: "Amazônia", entrevistados: ["A", "B"] });
    expect(() => JSON.stringify(dto)).not.toThrow();
  });
});

describe("adaptadores que falam com outros serviços", () => {
  it("ProfissionalProviderMQ consulta a fila e devolve profissionais de domínio", async () => {
    const rpc = { chamar: jest.fn().mockResolvedValue(poolPequeno().map(paraProfissionalDTO)) };
    const lista = await new ProfissionalProviderMQ(rpc as any, 1234).buscarTodos();
    expect(rpc.chamar).toHaveBeenCalledWith(FILAS.CONSULTA_PROFISSIONAIS, {}, 1234);
    expect(lista).toHaveLength(7);
    expect(typeof lista[0].getId()).toBe("string");
  });

  it("RegistroProjetoMQ pede o registro na fila consulta-projetos", async () => {
    const rpc = { chamar: jest.fn().mockResolvedValue({}) };
    await new RegistroProjetoMQ(rpc as any).registrar(novoProjeto({ id: "9" }));
    const [fila, req] = rpc.chamar.mock.calls[0];
    expect(fila).toBe(FILAS.CONSULTA_PROJETOS);
    expect(req).toMatchObject({ acao: "registrar", projeto: { id: 9 } });
  });
});

describe("BarramentoRabbitMQ", () => {
  const evento = () => {
    const prof = poolPequeno()[0];
    const e = new EventoRecomendacao("Recomendação de Equipe", new Equipe(new Date(), "formada", [new MembroEquipe(Papel.DIRETOR, false, prof)]), "Sistema");
    e.projetoId = "42";
    return e;
  };

  it("publica o evento em eventos-recomendacao no formato de integração", () => {
    const publicador = { publicar: jest.fn().mockResolvedValue(undefined) };
    new BarramentoRabbitMQ(publicador as any).publicar(evento());
    const [fila, msg] = publicador.publicar.mock.calls[0];
    expect(fila).toBe(FILAS.EVENTOS_RECOMENDACAO);
    expect(msg).toMatchObject({ tipo: "Recomendação de Equipe", dados: { projetoId: "42", membros: [{ papel: "DIRETOR", nome: "Ana Cos", profissionalId: "1" }] } });
    expect(msg.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("falha do broker não quebra o fluxo de negócio e assinantes locais continuam sendo chamados", async () => {
    const publicador = { publicar: jest.fn().mockRejectedValue(new Error("fora")) };
    const barramento = new BarramentoRabbitMQ(publicador as any);
    const ouvinte = jest.fn();
    barramento.assinar("*", ouvinte);
    expect(() => barramento.publicar(evento())).not.toThrow();
    await new Promise((r) => setImmediate(r));
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });
});

describe("HistoricoRecomendacaoTypeorm", () => {
  it("grava a recomendação com um registro por membro", async () => {
    const repo = { create: jest.fn((x) => x), save: jest.fn(async (x) => x), find: jest.fn().mockResolvedValue([]) };
    const equipe = new Equipe(new Date(), "formada", [new MembroEquipe(Papel.DIRETOR, true, poolPequeno()[0]), new MembroEquipe(Papel.EDITOR, false, poolPequeno()[2])]);
    const h = new HistoricoRecomendacaoTypeorm(repo as any);
    await h.registrar({ projetoId: "1", operacao: "RECOMENDACAO", estrategia: "x", equipe });
    const salvo = repo.save.mock.calls[0][0];
    expect(salvo).toMatchObject({ projetoId: "1", operacao: "RECOMENDACAO", statusEquipe: "formada" });
    expect(salvo.profissionais.map((p: any) => [p.profissionalId, p.papel, p.confirmado])).toEqual([["1", "DIRETOR", true], ["3", "EDITOR", false]]);
    await h.listar("1");
    expect(repo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { projetoId: "1" }, take: 50 }));
    await h.listar();
    expect(repo.find).toHaveBeenLastCalledWith(expect.objectContaining({ where: {} }));
  });
});
