import { DataSource } from "typeorm";
import { logEstruturado } from "../logger";
import { COMPETENCIAS_SEED, profissionaisSeed, projetosSeed } from "./dadosSeed";
import { Avaliacao } from "./Entidades/Avaliacao";
import { Competencias } from "./Entidades/Competencias";
import { CompetenciasProfissionais } from "./Entidades/CompetenciaProfissional";
import { Profissional } from "./Entidades/Profissionais";

/** Popula o banco de demonstração (só se estiver vazio). */
export async function semear(ds: DataSource): Promise<void> {
  if ((await ds.getRepository(Profissional).count()) > 0) {
    logEstruturado("info", "seed_ignorado", { motivo: "banco já populado" });
    return;
  }
  const projetos = new Map(projetosSeed().map((p) => [p.id, p]));
  await ds.transaction(async (em) => {
    const competencias = await em.save(COMPETENCIAS_SEED.map((nome) => em.create(Competencias, { nome })));
    const porNome = new Map(competencias.map((c) => [c.nome, c]));
    for (const dado of profissionaisSeed()) {
      const prof = await em.save(em.create(Profissional, { nome: dado.nome, disponibilidadeInicio: dado.disponibilidadeInicio, disponibilidadeFinal: dado.disponibilidadeFinal, precoMedio: dado.precoMedio }));
      await em.save(dado.competencias.map((c) => em.create(CompetenciasProfissionais, { competencia: porNome.get(c.nome)!, nivel: c.nivel, profissional: prof })));
      await em.save(
        dado.avaliacoes.map((a) => {
          const p = projetos.get(a.projetoId)!;
          return em.create(Avaliacao, {
            notaDoProfissional: a.nota, comentario: a.comentario, data: new Date(), papel: a.papel, profissional: prof,
            projetoId: p.id, projetoGenero: p.genero, projetoDuracaoMin: p.duracaoMin, projetoOrcamento: p.orcamento, projetoPrazo: p.prazo, projetoTipo: p.tipo,
          });
        })
      );
    }
  });
  logEstruturado("info", "seed_concluido", { profissionais: profissionaisSeed().length, competencias: COMPETENCIAS_SEED.length });
}
