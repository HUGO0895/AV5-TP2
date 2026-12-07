import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from "typeorm";
import { Recomendacao } from "./Recomendacao";

@Entity("recomendacao_profissionais")
export class RecomendacaoProfissional {
  @PrimaryColumn()
  recomendacaoId: number;

  @ManyToOne(() => Recomendacao, (r) => r.profissionais, { onDelete: "CASCADE" })
  @JoinColumn({ name: "recomendacaoId" })
  recomendacao: Recomendacao;

  /** Id no serviço de profissionais (sem FK: banco diferente). */
  @PrimaryColumn()
  profissionalId: string;

  @PrimaryColumn()
  papel: string;

  @Column({ default: false })
  confirmado: boolean;
}
