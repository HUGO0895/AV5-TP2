import Profissional from "../Equipe/Modelo/Profissional";
import { ProfissionalDTO } from "../mensageria/dto";

/** Só para testes: imita o que o cinebridge-profissionais envia pela fila (a API apenas desserializa). */
export function paraProfissionalDTO(p: Profissional): ProfissionalDTO {
  return {
    id: p.getId(), nome: p.nome,
    competencias: p.competencias.map((c) => ({ nome: c.nome, nivel: c.nivel })),
    disponibilidade: { inicio: p.disponibiliade.inicio.toISOString(), final: p.disponibiliade.final.toISOString() },
    precoMedio: p.precoMedio,
    avaliacoes: p.avaliacoes.map((a) => ({
      notaDoProfissional: a.notaDoProfissional, comentario: a.comentario, data: a.data.toISOString(), papel: a.papel,
      projeto: a.ProjetoAvaliador ? { id: a.ProjetoAvaliador.getId(), genero: a.ProjetoAvaliador.genero, duracaoMin: a.ProjetoAvaliador.duracaoMin, orcamento: a.ProjetoAvaliador.orcamento, prazo: a.ProjetoAvaliador.prazo.toISOString(), tipo: a.ProjetoAvaliador.tipo } : null,
    })),
  };
}
