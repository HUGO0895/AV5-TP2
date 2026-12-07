import "./observabilidade/tracing-init"; // PRIMEIRO import: liga o OpenTelemetry antes de http/fastify serem carregados
import "reflect-metadata";
import { ErroValidacao } from "./erros";
import { configBanco, portaHttp, urlRabbit } from "./infra/config";
import { bancoSaudavel, criarDataSource, inicializarBanco } from "./infra/banco";
import { encerrarAoReceberSinal, falharNaPartida } from "./infra/iniciar";
import { logEstruturado } from "./logger";
import { registrarMetricasDominio } from "./metricasDominio";
import { iniciarConfiguracaoRemota } from "./observabilidade/configuracaoRemota";
import ConexaoRabbit from "./mensageria/Conexao";
import { FILAS } from "./mensageria/filas";
import PublicadorFila from "./mensageria/PublicadorFila";
import { responderRPC } from "./mensageria/RPC";
import { ProjetoEntidade } from "./persistencia/Entidades/Projeto";
import { InitProjetos1790000000002 } from "./persistencia/migration/1790000000002-InitProjetos";
import { semear } from "./persistencia/semente";
import { construirServidor } from "./servidor";
import ServicoProjetos from "./ServicoProjetos";

/** cinebridge-projetos: ciclo de vida dos projetos (REST + fila "consulta-projetos") e eventos em "eventos-projetos". */
async function iniciar() {
  const ds = criarDataSource(configBanco(5433, "projetos_db"), [ProjetoEntidade], [InitProjetos1790000000002]);
  await inicializarBanco(ds);
  await semear(ds);

  const conexao = new ConexaoRabbit({ url: urlRabbit(), aoPerder: () => process.exit(1) });
  await conexao.conectar();
  await iniciarConfiguracaoRemota(conexao, "cinebridge-projetos");
  registrarMetricasDominio(ds);
  const publicador = new PublicadorFila(conexao);

  const servico = new ServicoProjetos(ds.getRepository(ProjetoEntidade), { publicar: (evento) => publicador.publicar(FILAS.EVENTOS_PROJETOS, evento) });

  await responderRPC(conexao, FILAS.CONSULTA_PROJETOS, async (req) => {
    switch (req?.acao) {
      case "registrar": return servico.registrar(req.projeto);
      case "buscar": return servico.buscar(Number(req.id));
      default: throw new ErroValidacao(`Ação desconhecida: ${String(req?.acao)}`);
    }
  });

  const app = construirServidor(servico, [
    { nome: "banco", verificar: () => bancoSaudavel(ds) },
    { nome: "rabbitmq", verificar: () => conexao.conectada },
  ]);
  await app.listen({ port: portaHttp(3002), host: "0.0.0.0" });
  logEstruturado("info", "servico_no_ar", { servico: "cinebridge-projetos", porta: portaHttp(3002) });
  encerrarAoReceberSinal(app, () => conexao.fechar(), () => ds.destroy());
}

iniciar().catch((e) => falharNaPartida("cinebridge-projetos", e));
