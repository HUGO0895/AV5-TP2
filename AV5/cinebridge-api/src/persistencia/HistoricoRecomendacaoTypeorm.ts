import { Repository } from "typeorm";
import { PortaHistoricoRecomendacao, RegistroRecomendacao } from "../servico/ServiceRecomendacao";
import { Recomendacao } from "./Entidades/Recomendacao";
import { RecomendacaoProfissional } from "./Entidades/RecomendacaoProfissional";

export type RepositorioRecomendacoes = Pick<Repository<Recomendacao>, "save" | "create" | "find">;

/** Persiste cada recomendação em recomendacoes-db. */
export default class HistoricoRecomendacaoTypeorm implements PortaHistoricoRecomendacao {
  constructor(private repo: RepositorioRecomendacoes) {}

  async registrar(r: RegistroRecomendacao): Promise<void> {
    const rec = this.repo.create({
      projetoId: r.projetoId, operacao: r.operacao, estrategia: r.estrategia, statusEquipe: r.equipe.status,
      equipe: JSON.parse(JSON.stringify(r.equipe)),
      profissionais: r.equipe.membrosEquipe.map((m) => Object.assign(new RecomendacaoProfissional(), { profissionalId: m.profissional.getId(), papel: m.papel, confirmado: m.confirmado })),
    });
    await this.repo.save(rec);
  }

  listar(projetoId?: string, limite = 50): Promise<Recomendacao[]> {
    return this.repo.find({ where: projetoId ? { projetoId } : {}, order: { id: "DESC" }, take: limite, relations: { profissionais: true } });
  }
}
