import { DataSource } from "typeorm";
import { logEstruturado } from "../logger";
import { projetosSeed } from "./dadosSeed";
import { ProjetoEntidade } from "./Entidades/Projeto";

export async function semear(ds: DataSource): Promise<void> {
  const repo = ds.getRepository(ProjetoEntidade);
  if ((await repo.count()) > 0) return;
  await repo.save(projetosSeed().map((p) => repo.create({ ...p, status: "EM_ANDAMENTO", dados: null })));
  logEstruturado("info", "seed_concluido", { projetos: projetosSeed().length });
}
