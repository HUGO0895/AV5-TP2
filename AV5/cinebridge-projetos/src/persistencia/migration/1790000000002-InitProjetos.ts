import { MigrationInterface, QueryRunner } from "typeorm";

/** Esquema inicial do banco deste microsserviço (gerado a partir das entidades). */
export class InitProjetos1790000000002 implements MigrationInterface {
    name = 'InitProjetos1790000000002'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "projetos" ("id" integer NOT NULL, "genero" character varying NOT NULL, "duracaoMin" integer NOT NULL, "orcamento" integer NOT NULL, "prazo" TIMESTAMP NOT NULL, "tipo" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'EM_ANDAMENTO', "dados" jsonb, "criadoEm" TIMESTAMP NOT NULL DEFAULT now(), "atualizadoEm" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_fb6b6aed4b30e10b976fe8bdf5b" PRIMARY KEY ("id"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "projetos"`);
    }
}
