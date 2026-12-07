import { MigrationInterface, QueryRunner } from "typeorm";

/** Esquema inicial do banco deste microsserviço (gerado a partir das entidades). */
export class InitProfissionais1790000000001 implements MigrationInterface {
    name = 'InitProfissionais1790000000001'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "avaliacao" ("id" SERIAL NOT NULL, "notaDoProfissional" integer NOT NULL, "comentario" character varying NOT NULL, "data" TIMESTAMP NOT NULL, "papel" character varying NOT NULL, "projetoId" integer NOT NULL, "projetoGenero" character varying NOT NULL, "projetoDuracaoMin" integer NOT NULL, "projetoOrcamento" integer NOT NULL, "projetoPrazo" TIMESTAMP NOT NULL, "projetoTipo" character varying NOT NULL, "profissionalId" integer NOT NULL, CONSTRAINT "CHK_16fd498ddc8664e10131a69d48" CHECK ("notaDoProfissional">0 AND "notaDoProfissional"<=5), CONSTRAINT "PK_fd3e156019eb4b68c6c9f746d51" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "competencias" ("id" SERIAL NOT NULL, "nome" character varying NOT NULL, CONSTRAINT "UQ_fe0116eb3d110a225b075a363c5" UNIQUE ("nome"), CONSTRAINT "PK_5200c17b2042a1db2e495f3af37" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "competencias_profissionais" ("id" SERIAL NOT NULL, "nivel" integer NOT NULL, "competenciaId" integer NOT NULL, "profissionalId" integer NOT NULL, CONSTRAINT "PK_47f1427ba9f85414c87156764df" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "profissional" ("id" SERIAL NOT NULL, "nome" character varying NOT NULL, "disponibilidadeInicio" TIMESTAMP NOT NULL, "disponibilidadeFinal" TIMESTAMP NOT NULL, "precoMedio" integer NOT NULL, CONSTRAINT "PK_2e385f6afaa389d36d3d718536f" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "avaliacao" ADD CONSTRAINT "FK_daee555a959dcd6c61a45146ae2" FOREIGN KEY ("profissionalId") REFERENCES "profissional"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "competencias_profissionais" ADD CONSTRAINT "FK_d94d852c431003fd3c1d8b54968" FOREIGN KEY ("competenciaId") REFERENCES "competencias"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "competencias_profissionais" ADD CONSTRAINT "FK_90030102b0f2cb1bedb08a41b41" FOREIGN KEY ("profissionalId") REFERENCES "profissional"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "competencias_profissionais" DROP CONSTRAINT "FK_90030102b0f2cb1bedb08a41b41"`);
        await queryRunner.query(`ALTER TABLE "competencias_profissionais" DROP CONSTRAINT "FK_d94d852c431003fd3c1d8b54968"`);
        await queryRunner.query(`ALTER TABLE "avaliacao" DROP CONSTRAINT "FK_daee555a959dcd6c61a45146ae2"`);
        await queryRunner.query(`DROP TABLE "profissional"`);
        await queryRunner.query(`DROP TABLE "competencias_profissionais"`);
        await queryRunner.query(`DROP TABLE "competencias"`);
        await queryRunner.query(`DROP TABLE "avaliacao"`);
    }
}
