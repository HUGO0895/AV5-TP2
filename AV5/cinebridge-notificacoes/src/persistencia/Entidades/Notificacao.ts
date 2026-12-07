import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from "typeorm";

@Entity("notificacoes")
export class Notificacao {
  @PrimaryGeneratedColumn()
  id: number;

  /** Id do evento de origem (útil para rastrear e detectar reentregas). */
  @Index()
  @Column({ nullable: false })
  eventoId: string;

  @Column({ nullable: false })
  tipoEvento: string;

  @Column({ nullable: false })
  origem: string;

  @Column({ type: "varchar", nullable: false })
  canal: "EMAIL" | "INTERNA";

  @Column({ nullable: false })
  destinatario: string;

  @Column({ type: "text", nullable: false })
  mensagem: string;

  @Column({ type: "jsonb", nullable: true })
  payload: Record<string, unknown> | null;

  @CreateDateColumn()
  criadoEm: Date;
}
