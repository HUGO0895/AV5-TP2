import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from "typeorm";
import { Avaliacao } from "./Avaliacao";
import { CompetenciasProfissionais } from "./CompetenciaProfissional";

@Entity()
export class Profissional {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ nullable: false })
  nome: string;

  @OneToMany(() => CompetenciasProfissionais, (cp) => cp.profissional, { eager: true, cascade: true })
  competencias: CompetenciasProfissionais[];

  @Column({ nullable: false })
  disponibilidadeInicio: Date;

  @Column({ nullable: false })
  disponibilidadeFinal: Date;

  @Column({ nullable: false })
  precoMedio: number;

  @OneToMany(() => Avaliacao, (a) => a.profissional, { eager: true })
  avaliacao: Avaliacao[];
}
