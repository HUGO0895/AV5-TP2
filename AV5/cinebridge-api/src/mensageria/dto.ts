import Avaliacao from "../Equipe/Modelo/Avaliacao";
import { Papel } from "../Equipe/Enum/papel";
import Competencias from "../Equipe/Modelo/Competencias";
import Profissional from "../Equipe/Modelo/Profissional";
import Projeto from "../Projetos/Modelo/projetos";
import { Genero } from "../Projetos/Enum/TipoGenero";
import { TipoProjeto } from "../Projetos/Enum/TipoProjeto";

/** Formatos trafegados pelo RabbitMQ (JSON puro: datas em ISO, sem Map nem classes). */

export interface ProjetoResumoDTO {
  id: string;
  genero: string;
  duracaoMin: number;
  orcamento: number;
  prazo: string;
  tipo: string;
}

export interface AvaliacaoDTO {
  notaDoProfissional: number;
  comentario: string;
  data: string;
  papel: string;
  /** Projeto avaliado (snapshot); ausente em avaliações sem projeto associado. */
  projeto: ProjetoResumoDTO | null;
}

export interface ProfissionalDTO {
  id: string;
  nome: string;
  competencias: Array<{ nome: string; nivel: number }>;
  disponibilidade: { inicio: string; final: string };
  precoMedio: number;
  avaliacoes: AvaliacaoDTO[];
}

/** Requisição da fila "consulta-profissionais". Sem `ids`, devolve todos. */
export interface ConsultaProfissionaisDTO {
  ids?: string[];
}

export function deProfissionalDTO(d: ProfissionalDTO): Profissional {
  return new Profissional(
    d.id,
    d.nome,
    d.competencias.map((c) => new Competencias(c.nivel, c.nome)),
    { inicio: new Date(d.disponibilidade.inicio), final: new Date(d.disponibilidade.final) },
    d.precoMedio,
    d.avaliacoes.map(
      (a) =>
        new Avaliacao(
          a.notaDoProfissional,
          a.comentario,
          new Date(a.data),
          a.papel as Papel,
          (a.projeto
            ? new Projeto(a.projeto.id, a.projeto.genero as Genero, a.projeto.duracaoMin, a.projeto.orcamento, new Date(a.projeto.prazo), a.projeto.tipo as TipoProjeto)
            : null) as unknown as Projeto
        )
    )
  );
}

/** Projeto de domínio -> JSON que o serviço de projetos sabe armazenar (competências e pesos viram objetos). */
export interface ProjetoRegistroDTO {
  id: number;
  genero: string;
  tipo: string;
  duracaoMin: number;
  orcamento: number;
  prazo: string;
  estrategia?: string;
  competencias?: Record<string, Array<{ nome: string; nivel: number }>>;
  pesos?: Record<string, number>;
  detalhes?: Record<string, unknown>;
}

const CAMPOS_BASE = new Set(["id", "genero", "tipo", "duracaoMin", "orcamento", "prazo", "equipe", "competencias", "estrategia", "pesos", "servicoPrincipal"]);

export function paraProjetoRegistroDTO(p: Projeto): ProjetoRegistroDTO {
  const competencias: Record<string, Array<{ nome: string; nivel: number }>> = {};
  p.competencias?.forEach((lista, papel) => (competencias[papel] = lista.map((c) => ({ nome: c.nome, nivel: c.nivel }))));
  const pesos: Record<string, number> = {};
  p.pesos?.forEach((peso, papel) => (pesos[papel] = peso));
  // Atributos próprios do tipo (tema, entrevistados, cliente...) viajam em "detalhes".
  const detalhes: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(p)) {
    if (!CAMPOS_BASE.has(chave) && typeof valor !== "function" && valor !== undefined) detalhes[chave] = valor;
  }
  return {
    id: Number(p.getId()),
    genero: p.genero,
    tipo: p.tipo,
    duracaoMin: p.duracaoMin,
    orcamento: p.orcamento,
    prazo: p.prazo.toISOString(),
    estrategia: p.estrategia,
    competencias,
    pesos,
    detalhes,
  };
}

/** Envelope de evento publicado nas filas "eventos-*" e consumido pelo serviço de notificações. */
export interface EventoIntegracao {
  id: string;
  tipo: string;
  origem: string;
  ocorridoEm: string;
  dados: Record<string, unknown>;
}
