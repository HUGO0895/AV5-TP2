import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from "typeorm";

export type StatusProjeto = "EM_ANDAMENTO" | "FINALIZADO";

/** Fonte de verdade dos projetos audiovisuais. O id é informado pelo cliente (o mesmo usado em /recomendacao). */
@Entity("projetos")
export class ProjetoEntidade {
  @PrimaryColumn()
  id: number;

  @Column({ nullable: false })
  genero: string;

  @Column({ nullable: false })
  duracaoMin: number;

  @Column({ nullable: false })
  orcamento: number;

  @Column({ nullable: false })
  prazo: Date;

  @Column({ nullable: false })
  tipo: string;

  @Column({ type: "varchar", default: "EM_ANDAMENTO" })
  status: StatusProjeto;

  /** Estratégia, competências, pesos e detalhes do tipo (tema, cliente...) como recebidos. */
  @Column({ type: "jsonb", nullable: true })
  dados: Record<string, unknown> | null;

  @CreateDateColumn()
  criadoEm: Date;

  @UpdateDateColumn()
  atualizadoEm: Date;
}
