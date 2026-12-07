import { Repository } from "typeorm";
import { ErroNegocio } from "./erros";
import { ConsultaProfissionaisDTO, ProfissionalDTO } from "./mensageria/dto";
import { Competencias } from "./persistencia/Entidades/Competencias";
import { CompetenciasProfissionais } from "./persistencia/Entidades/CompetenciaProfissional";
import { Profissional } from "./persistencia/Entidades/Profissionais";

export interface NovoProfissional {
  nome: string;
  disponibilidadeInicio: string;
  disponibilidadeFinal: string;
  precoMedio: number;
  competencias: Array<{ nome: string; nivel: number }>;
}

export function paraDTO(p: Profissional): ProfissionalDTO {
  return {
    id: String(p.id),
    nome: p.nome,
    competencias: p.competencias.map((c) => ({ nome: c.competencia.nome, nivel: c.nivel })),
    disponibilidade: { inicio: p.disponibilidadeInicio.toISOString(), final: p.disponibilidadeFinal.toISOString() },
    precoMedio: p.precoMedio,
    avaliacoes: p.avaliacao.map((a) => ({
      notaDoProfissional: a.notaDoProfissional,
      comentario: a.comentario,
      data: a.data.toISOString(),
      papel: a.papel,
      projeto: { id: String(a.projetoId), genero: a.projetoGenero, duracaoMin: a.projetoDuracaoMin, orcamento: a.projetoOrcamento, prazo: a.projetoPrazo.toISOString(), tipo: a.projetoTipo },
    })),
  };
}

/** Casos de uso de "Gestão de Profissionais": consulta (REST e fila) e cadastro. */
export default class ServicoProfissionais {
  constructor(
    private profissionais: Pick<Repository<Profissional>, "find" | "save" | "create">,
    private competencias: Pick<Repository<Competencias>, "findOneBy" | "save" | "create">
  ) {}

  /** Atende a fila "consulta-profissionais". */
  async consultar(consulta: ConsultaProfissionaisDTO = {}): Promise<ProfissionalDTO[]> {
    const todos = (await this.profissionais.find({ order: { id: "ASC" } })).map(paraDTO);
    if (!consulta.ids?.length) return todos;
    const alvo = new Set(consulta.ids.map(String));
    return todos.filter((p) => alvo.has(p.id));
  }

  async buscar(id: string): Promise<ProfissionalDTO | undefined> {
    return (await this.consultar({ ids: [id] }))[0];
  }

  async cadastrar(dados: NovoProfissional): Promise<ProfissionalDTO> {
    const inicio = new Date(dados.disponibilidadeInicio);
    const final = new Date(dados.disponibilidadeFinal);
    if (final <= inicio) throw new ErroNegocio("A disponibilidade final deve ser posterior à inicial");

    const profissional = this.profissionais.create({ nome: dados.nome, disponibilidadeInicio: inicio, disponibilidadeFinal: final, precoMedio: dados.precoMedio, avaliacao: [] });
    profissional.competencias = [];
    for (const c of dados.competencias) {
      let comp = await this.competencias.findOneBy({ nome: c.nome });
      if (!comp) comp = await this.competencias.save(this.competencias.create({ nome: c.nome }));
      const vinculo = new CompetenciasProfissionais();
      vinculo.competencia = comp;
      vinculo.nivel = c.nivel;
      profissional.competencias.push(vinculo);
    }
    const salvo = await this.profissionais.save(profissional);
    return (await this.buscar(String(salvo.id)))!;
  }
}
