import { MigrationInterface, QueryRunner } from "typeorm";

/** Esquema inicial do banco deste microsserviço (gerado a partir das entidades). */
export class InitRecomendacoes1790000000003 implements MigrationInterface {
    name = 'InitRecomendacoes1790000000003'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "recomendacao_profissionais" ("recomendacaoId" integer NOT NULL, "profissionalId" character varying NOT NULL, "papel" character varying NOT NULL, "confirmado" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_cabaef8ca6e73cd286f25154221" PRIMARY KEY ("recomendacaoId", "profissionalId", "papel"))`);
        await queryRunner.query(`CREATE TABLE "recomendacao" ("id" SERIAL NOT NULL, "projetoId" character varying NOT NULL, "operacao" character varying NOT NULL, "estrategia" character varying NOT NULL, "statusEquipe" character varying NOT NULL, "equipe" jsonb NOT NULL, "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_bcb5e25a9fd4f9075d44ecd9ee0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_3d38a77ee1f9726285951e2672" ON "recomendacao"  ("projetoId") `);
        await queryRunner.query(`ALTER TABLE "recomendacao_profissionais" ADD CONSTRAINT "FK_4332c82d55ac2bcd8ec330cb974" FOREIGN KEY ("recomendacaoId") REFERENCES "recomendacao"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "recomendacao_profissionais" DROP CONSTRAINT "FK_4332c82d55ac2bcd8ec330cb974"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3d38a77ee1f9726285951e2672"`);
        await queryRunner.query(`DROP TABLE "recomendacao"`);
        await queryRunner.query(`DROP TABLE "recomendacao_profissionais"`);
    }
}
