import { Check, Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Profissional } from "./Profissionais";

/**
 * Cada microsserviço tem o seu banco, então não existe FK para a tabela de projetos (que mora em projetos-db).
 * A avaliação guarda o id do projeto avaliado e uma cópia (snapshot) dos dados que o recomendador usa.
 */
@Entity()
@Check(`"notaDoProfissional">0 AND "notaDoProfissional"<=5`)
export class Avaliacao {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ nullable: false })
  notaDoProfissional: number;

  @Column({ nullable: false })
  comentario: string;

  @Column({ nullable: false })
  data: Date;

  @Column({ nullable: false })
  papel: string;

  @ManyToOne(() => Profissional, (p) => p.avaliacao, { nullable: false, onDelete: "CASCADE" })
  @JoinColumn({ name: "profissionalId" })
  profissional: Profissional;

  @Column({ nullable: false })
  projetoId: number;

  @Column({ nullable: false })
  projetoGenero: string;

  @Column({ nullable: false })
  projetoDuracaoMin: number;

  @Column({ nullable: false })
  projetoOrcamento: number;

  @Column({ nullable: false })
  projetoPrazo: Date;

  @Column({ nullable: false })
  projetoTipo: string;
}
