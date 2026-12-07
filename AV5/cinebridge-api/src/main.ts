import "./observabilidade/tracing-init"; // PRIMEIRO import: liga o OpenTelemetry antes de http/fastify serem carregados
import "reflect-metadata";
import { configuracao } from "./configuracao/ConfiguracaoDinamica";
import { logger, logEstruturado } from "./logger";
import { iniciarConfiguracaoRemota } from "./observabilidade/configuracaoRemota";
import ObservadorMetricas from "./Observer/ObservadorMetricas";
import { estrategiasDisponiveis } from "./Strategy/StrategyFactory";
import { ClienteRPC, ConexaoRabbit, PublicadorFila } from "./mensageria";
import AuditoriaRecomendacao from "./Observer/AuditoriaRecomendacao";
import PublicadorEventos from "./Observer/PublicadorEventos";
import RegistroFabricas from "./Fabricas/RegistroFabricas";
import { construirServidor } from "./server";
import ServiceRecomendacao from "./servico/ServiceRecomendacao";
import SistemaRecomendacao from "./SistemaRecomendacao/SistemaRecomendacao";
import { configBanco, portaHttp, urlRabbit } from "./infra/config";
import { bancoSaudavel, criarDataSource, inicializarBanco } from "./infra/banco";
import { encerrarAoReceberSinal, falharNaPartida } from "./infra/iniciar";
import BarramentoRabbitMQ from "./integracao/BarramentoRabbitMQ";
import { Recomendacao } from "./persistencia/Entidades/Recomendacao";
import { RecomendacaoProfissional } from "./persistencia/Entidades/RecomendacaoProfissional";
import HistoricoRecomendacaoTypeorm from "./persistencia/HistoricoRecomendacaoTypeorm";
import { InitRecomendacoes1790000000003 } from "./persistencia/migration/1790000000003-InitRecomendacoes";
import ProfissionalProviderMQ from "./integracao/ProfissionalProviderMQ";
import RegistroProjetoMQ from "./integracao/RegistroProjetoMQ";

/**
 * cinebridge-api: ponto de entrada REST. Não acessa o banco de profissionais nem o de projetos:
 * consulta os outros serviços pelo RabbitMQ e só persiste as próprias recomendações.
 */
async function iniciar() {
  const ds = criarDataSource(configBanco(5434, "recomendacoes_db"), [Recomendacao, RecomendacaoProfissional], [InitRecomendacoes1790000000003]);
  await inicializarBanco(ds);

  const conexao = new ConexaoRabbit({ url: urlRabbit(), aoPerder: () => process.exit(1) });
  await conexao.conectar();
  const publicador = new PublicadorFila(conexao);
  const timeoutMs = Number(process.env.RPC_TIMEOUT_MS ?? 5000);
  const rpc = new ClienteRPC(conexao, publicador, timeoutMs);

  // Configuração dinâmica: o cinebridge-governanca publica mudanças (estratégia, cache, amostragem de traces) e elas valem na hora.
  await iniciarConfiguracaoRemota(conexao, "cinebridge-api", {
    estrategia: (m) => void configuracao.definirEstrategiaForcada(m.estrategia, estrategiasDisponiveis, m.motivo, m.origem),
    cache: (m) => configuracao.definirCache(m, m.motivo, m.origem),
  });

  const registro = RegistroFabricas.padrao();
  // E-mail e mensagens internas agora são responsabilidade do cinebridge-notificacoes (via eventos no RabbitMQ).
  const sistema = new SistemaRecomendacao([new AuditoriaRecomendacao(), new PublicadorEventos(new BarramentoRabbitMQ(publicador)), new ObservadorMetricas()], registro);
  const historico = new HistoricoRecomendacaoTypeorm(ds.getRepository(Recomendacao));
  const service = new ServiceRecomendacao(new ProfissionalProviderMQ(rpc), sistema, {}, { registroProjeto: new RegistroProjetoMQ(rpc), historico });

  const app = construirServidor(service, { loggerInstance: logger }, registro, {
    verificacoesSaude: [
      { nome: "banco", verificar: () => bancoSaudavel(ds) },
      { nome: "rabbitmq", verificar: () => conexao.conectada },
    ],
    listarHistorico: (projetoId) => historico.listar(projetoId),
  });
  await app.listen({ port: portaHttp(3000), host: "0.0.0.0" });
  logEstruturado("info", "servico_no_ar", { servico: "cinebridge-api", porta: portaHttp(3000) });
  encerrarAoReceberSinal(app, () => conexao.fechar(), () => ds.destroy());
}

iniciar().catch((e) => falharNaPartida("cinebridge-api", e));
