import { MigrationInterface, QueryRunner } from "typeorm";

/** Esquema inicial do banco deste microsserviço (gerado a partir das entidades). */
export class InitNotificacoes1790000000004 implements MigrationInterface {
    name = 'InitNotificacoes1790000000004'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "notificacoes" ("id" SERIAL NOT NULL, "eventoId" character varying NOT NULL, "tipoEvento" character varying NOT NULL, "origem" character varying NOT NULL, "canal" character varying NOT NULL, "destinatario" character varying NOT NULL, "mensagem" text NOT NULL, "payload" jsonb, "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_1161e00a97df46d9d3c5eed6545" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_215511c67519d48d7ca8c32fa3" ON "notificacoes"  ("eventoId") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_215511c67519d48d7ca8c32fa3"`);
        await queryRunner.query(`DROP TABLE "notificacoes"`);
    }
}
