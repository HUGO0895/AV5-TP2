import Projeto from "../Projetos/Modelo/projetos";
import { ChamadorRPC } from "../mensageria/RPC";
import { FILAS } from "../mensageria/filas";
import { paraProjetoRegistroDTO } from "../mensageria/dto";
import { PortaRegistroProjeto } from "../servico/ServiceRecomendacao";

/** Pede ao serviço de projetos (fila "consulta-projetos") que registre/atualize o projeto recomendado. */
export default class RegistroProjetoMQ implements PortaRegistroProjeto {
  constructor(private rpc: ChamadorRPC, private timeoutMs?: number) {}

  async registrar(projeto: Projeto): Promise<void> {
    await this.rpc.chamar(FILAS.CONSULTA_PROJETOS, { acao: "registrar", projeto: paraProjetoRegistroDTO(projeto) }, this.timeoutMs);
  }
}
