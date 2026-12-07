import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn } from "typeorm";
import { RecomendacaoProfissional } from "./RecomendacaoProfissional";

/** Histórico de cada recomendação/substituição/resposta de convite. Referencia o projeto só pelo id (ele mora em outro banco). */
@Entity("recomendacao")
export class Recomendacao {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ nullable: false })
  projetoId: string;

  @Column({ nullable: false })
  operacao: string;

  @Column({ nullable: false })
  estrategia: string;

  @Column({ nullable: false })
  statusEquipe: string;

  @Column({ type: "jsonb", nullable: false })
  equipe: Record<string, unknown>;

  @OneToMany(() => RecomendacaoProfissional, (rp) => rp.recomendacao, { cascade: true })
  profissionais: RecomendacaoProfissional[];

  @CreateDateColumn()
  criadoEm: Date;
}
