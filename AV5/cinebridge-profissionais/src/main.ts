import "./observabilidade/tracing-init"; // PRIMEIRO import: liga o OpenTelemetry antes de http/fastify serem carregados
import "reflect-metadata";
import { configBanco, portaHttp, urlRabbit } from "./infra/config";
import { bancoSaudavel, criarDataSource, inicializarBanco } from "./infra/banco";
import { encerrarAoReceberSinal, falharNaPartida } from "./infra/iniciar";
import { logEstruturado } from "./logger";
import { registrarMetricasDominio } from "./metricasDominio";
import { iniciarConfiguracaoRemota } from "./observabilidade/configuracaoRemota";
import ConexaoRabbit from "./mensageria/Conexao";
import { FILAS } from "./mensageria/filas";
import { responderRPC } from "./mensageria/RPC";
import { Avaliacao } from "./persistencia/Entidades/Avaliacao";
import { Competencias } from "./persistencia/Entidades/Competencias";
import { CompetenciasProfissionais } from "./persistencia/Entidades/CompetenciaProfissional";
import { Profissional } from "./persistencia/Entidades/Profissionais";
import { InitProfissionais1790000000001 } from "./persistencia/migration/1790000000001-InitProfissionais";
import { semear } from "./persistencia/semente";
import { construirServidor } from "./servidor";
import ServicoProfissionais from "./ServicoProfissionais";

/** cinebridge-profissionais: cadastro/consulta de profissionais (REST) + respostas à fila "consulta-profissionais". */
async function iniciar() {
  const ds = criarDataSource(configBanco(5432, "profissionais_db"), [Profissional, Competencias, CompetenciasProfissionais, Avaliacao], [InitProfissionais1790000000001]);
  await inicializarBanco(ds);
  await semear(ds);

  const conexao = new ConexaoRabbit({ url: urlRabbit(), aoPerder: () => process.exit(1) });
  await conexao.conectar();
  await iniciarConfiguracaoRemota(conexao, "cinebridge-profissionais");
  registrarMetricasDominio(ds);

  const servico = new ServicoProfissionais(ds.getRepository(Profissional), ds.getRepository(Competencias));
  await responderRPC(conexao, FILAS.CONSULTA_PROFISSIONAIS, (req) => servico.consultar(req ?? {}));

  const app = construirServidor(servico, [
    { nome: "banco", verificar: () => bancoSaudavel(ds) },
    { nome: "rabbitmq", verificar: () => conexao.conectada },
  ]);
  await app.listen({ port: portaHttp(3001), host: "0.0.0.0" });
  logEstruturado("info", "servico_no_ar", { servico: "cinebridge-profissionais", porta: portaHttp(3001) });
  encerrarAoReceberSinal(app, () => conexao.fechar(), () => ds.destroy());
}

iniciar().catch((e) => falharNaPartida("cinebridge-profissionais", e));
