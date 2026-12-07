import "./observabilidade/tracing-init"; // PRIMEIRO import: liga o OpenTelemetry antes de http/fastify serem carregados
import Auditoria from "./auditoria";
import { ClienteDocker } from "./docker";
import { lerConfig, portaHttp, urlRabbit } from "./infra/config";
import { encerrarAoReceberSinal, falharNaPartida } from "./infra/iniciar";
import { logEstruturado } from "./logger";
import ConexaoRabbit from "./mensageria/Conexao";
import Motor from "./motor";
import { ClientePrometheus } from "./prometheus";
import { PublicadorConfiguracao } from "./publicador";
import RegraCache from "./regras/RegraCache";
import RegraEscalonamento from "./regras/RegraEscalonamento";
import RegraEstrategia from "./regras/RegraEstrategia";
import RegraRetencao from "./regras/RegraRetencao";
import { construirServidor } from "./servidor";

/**
 * cinebridge-governanca: lê métricas do Prometheus, aplica as regras e publica ordens de configuração no RabbitMQ
 * (e, para escalonar, fala com a API do Docker). Cada decisão vai para o log de auditoria.
 */
async function iniciar() {
  const cfg = lerConfig();
  const conexao = new ConexaoRabbit({ url: urlRabbit(), aoPerder: () => process.exit(1) });
  await conexao.conectar();

  const auditoria = new Auditoria(cfg.auditoriaArquivo);
  const ambiente = {
    metricas: new ClientePrometheus(cfg.prometheusUrl),
    publicador: new PublicadorConfiguracao(conexao),
    docker: new ClienteDocker(cfg.dockerSocket, cfg.escalonamento.rede),
    auditoria,
    agora: Date.now,
    simulacao: cfg.simulacao,
  };
  const regraCache = new RegraCache(ambiente, cfg.cache);
  const regraRetencao = new RegraRetencao(ambiente, cfg.retencao);
  const regras = [new RegraEstrategia(ambiente, cfg.estrategia), regraCache, new RegraEscalonamento(ambiente, cfg.escalonamento), regraRetencao];
  const motor = new Motor(regras, cfg.intervaloMs);
  motor.iniciar();

  const app = construirServidor(auditoria, () => ({ simulacao: cfg.simulacao, cache: regraCache.estado, retencao: regraRetencao.estado, regras: regras.map((r) => r.nome) }), [
    { nome: "rabbitmq", verificar: () => conexao.conectada },
  ]);
  await app.listen({ port: portaHttp(3004), host: "0.0.0.0" });
  logEstruturado("info", "servico_no_ar", { servico: "cinebridge-governanca", porta: portaHttp(3004), simulacao: cfg.simulacao });
  encerrarAoReceberSinal(app, async () => motor.parar(), () => conexao.fechar());
}

iniciar().catch((e) => falharNaPartida("cinebridge-governanca", e));
