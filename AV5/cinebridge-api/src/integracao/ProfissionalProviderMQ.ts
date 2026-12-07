import Profissional from "../Equipe/Modelo/Profissional";
import { ChamadorRPC } from "../mensageria/RPC";
import { FILAS } from "../mensageria/filas";
import { ConsultaProfissionaisDTO, ProfissionalDTO, deProfissionalDTO } from "../mensageria/dto";
import { ProfissionalProvider } from "../servico/ServiceRecomendacao";

/**
 * Substitui a chamada direta ao banco/HTTP: publica uma consulta na fila "consulta-profissionais"
 * e espera a resposta numa fila de retorno exclusiva. O cache/retry/fallback continua no ServiceRecomendacao.
 */
export default class ProfissionalProviderMQ implements ProfissionalProvider {
  constructor(private rpc: ChamadorRPC, private timeoutMs?: number) {}

  async buscarTodos(): Promise<Array<Profissional>> {
    const consulta: ConsultaProfissionaisDTO = {};
    const dtos = await this.rpc.chamar<ProfissionalDTO[]>(FILAS.CONSULTA_PROFISSIONAIS, consulta, this.timeoutMs);
    return dtos.map(deProfissionalDTO);
  }
}
