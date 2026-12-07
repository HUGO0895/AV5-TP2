import { randomUUID } from "crypto";
import { Repository } from "typeorm";
import { ErroNegocio } from "./erros";
import { logEstruturado } from "./logger";
import { EventoIntegracao, ProjetoRegistroDTO } from "./mensageria/dto";
import { ProjetoEntidade } from "./persistencia/Entidades/Projeto";

export const EVENTOS_PROJETO = {
  CRIADO: "PROJETO_CRIADO",
  ATUALIZADO: "PROJETO_ATUALIZADO",
  FINALIZADO: "PROJETO_FINALIZADO",
} as const;

export type RepositorioProjetos = Pick<Repository<ProjetoEntidade>, "findOneBy" | "find" | "save" | "create">;

/** Porta de saída: quem publica os eventos (RabbitMQ em produção, dublê nos testes). */
export interface PublicadorEventosProjeto {
  publicar(evento: EventoIntegracao): Promise<void>;
}

const ORIGEM = "cinebridge-projetos";

/** Gestão de Projetos: persiste e, a cada mudança relevante, publica um evento para o serviço de notificações. */
export default class ServicoProjetos {
  constructor(private repo: RepositorioProjetos, private publicador: PublicadorEventosProjeto) {}

  async criar(dto: ProjetoRegistroDTO): Promise<ProjetoEntidade> {
    if (await this.repo.findOneBy({ id: dto.id })) throw new ErroNegocio(`Projeto ${dto.id} já existe`);
    const salvo = await this.repo.save(this.repo.create({ ...this.paraEntidade(dto), status: "EM_ANDAMENTO" }));
    await this.emitir(EVENTOS_PROJETO.CRIADO, salvo);
    return salvo;
  }

  /** Usado pelo recomendador via fila: cria o projeto se for novo, senão atualiza (idempotente). */
  async registrar(dto: ProjetoRegistroDTO): Promise<ProjetoEntidade> {
    const existente = await this.repo.findOneBy({ id: dto.id });
    if (!existente) return this.criar(dto);
    return this.atualizar(dto.id, dto);
  }

  async atualizar(id: number, parcial: Partial<ProjetoRegistroDTO>): Promise<ProjetoEntidade> {
    const atual = await this.exigir(id);
    if (atual.status === "FINALIZADO") throw new ErroNegocio(`Projeto ${id} já foi finalizado`);
    const novo = this.paraEntidade({ ...this.paraDto(atual), ...parcial, id });
    const salvo = await this.repo.save({ ...atual, ...novo, status: atual.status });
    await this.emitir(EVENTOS_PROJETO.ATUALIZADO, salvo);
    return salvo;
  }

  async finalizar(id: number): Promise<ProjetoEntidade> {
    const atual = await this.exigir(id);
    if (atual.status === "FINALIZADO") throw new ErroNegocio(`Projeto ${id} já foi finalizado`);
    const salvo = await this.repo.save({ ...atual, status: "FINALIZADO" as const });
    await this.emitir(EVENTOS_PROJETO.FINALIZADO, salvo);
    return salvo;
  }

  async buscar(id: number): Promise<ProjetoEntidade | null> {
    return this.repo.findOneBy({ id });
  }

  async listar(): Promise<ProjetoEntidade[]> {
    return this.repo.find({ order: { id: "ASC" } });
  }

  private async exigir(id: number): Promise<ProjetoEntidade> {
    const p = await this.repo.findOneBy({ id });
    if (!p) throw new ErroNegocio(`Projeto ${id} não encontrado`);
    return p;
  }

  private paraEntidade(d: ProjetoRegistroDTO): Partial<ProjetoEntidade> {
    return {
      id: d.id, genero: d.genero, tipo: d.tipo, duracaoMin: d.duracaoMin, orcamento: d.orcamento, prazo: new Date(d.prazo),
      dados: { estrategia: d.estrategia ?? null, competencias: d.competencias ?? {}, pesos: d.pesos ?? {}, detalhes: d.detalhes ?? {} },
    };
  }

  private paraDto(p: ProjetoEntidade): ProjetoRegistroDTO {
    const dados = (p.dados ?? {}) as Record<string, any>;
    return { id: p.id, genero: p.genero, tipo: p.tipo, duracaoMin: p.duracaoMin, orcamento: p.orcamento, prazo: p.prazo.toISOString(), estrategia: dados.estrategia ?? undefined, competencias: dados.competencias, pesos: dados.pesos, detalhes: dados.detalhes };
  }

  /** A mudança já está gravada: se o broker falhar, registramos o erro mas não desfazemos o projeto. */
  private async emitir(tipo: string, p: ProjetoEntidade): Promise<void> {
    const evento: EventoIntegracao = {
      id: randomUUID(), tipo, origem: ORIGEM, ocorridoEm: new Date().toISOString(),
      dados: { projetoId: p.id, genero: p.genero, tipoProjeto: p.tipo, orcamento: p.orcamento, prazo: p.prazo.toISOString(), status: p.status },
    };
    try {
      await this.publicador.publicar(evento);
    } catch (erro) {
      logEstruturado("error", "evento_nao_publicado", { tipo, projetoId: p.id, erro: String(erro) });
    }
  }
}
