import "./observabilidade/tracing-init"; // PRIMEIRO import: liga o OpenTelemetry antes de http/fastify serem carregados
import "reflect-metadata";
import { configBanco, portaHttp, urlRabbit } from "./infra/config";
import { bancoSaudavel, criarDataSource, inicializarBanco } from "./infra/banco";
import { encerrarAoReceberSinal, falharNaPartida } from "./infra/iniciar";
import { iniciarConfiguracaoRemota } from "./observabilidade/configuracaoRemota";
import { logEstruturado } from "./logger";
import ConexaoRabbit from "./mensageria/Conexao";
import { consumirFila } from "./mensageria/Consumidor";
import { FILAS } from "./mensageria/filas";
import { DespachanteEventos, NotificadorEmail, NotificadorInterno } from "./Observadores";
import { Notificacao } from "./persistencia/Entidades/Notificacao";
import { InitNotificacoes1790000000004 } from "./persistencia/migration/1790000000004-InitNotificacoes";
import { construirServidor } from "./servidor";

/** cinebridge-notificacoes: consome "eventos-projetos" e "eventos-recomendacao" e dispara os alertas. */
async function iniciar() {
  const ds = criarDataSource(configBanco(5435, "notificacoes_db"), [Notificacao], [InitNotificacoes1790000000004]);
  await inicializarBanco(ds);

  const conexao = new ConexaoRabbit({ url: urlRabbit(), aoPerder: () => process.exit(1) });
  await conexao.conectar();
  await iniciarConfiguracaoRemota(conexao, "cinebridge-notificacoes");

  const repo = ds.getRepository(Notificacao);
  const despachante = new DespachanteEventos([new NotificadorEmail(repo), new NotificadorInterno(repo)]);
  for (const fila of [FILAS.EVENTOS_PROJETOS, FILAS.EVENTOS_RECOMENDACAO]) {
    await consumirFila(conexao, fila, (evento) => despachante.despachar(evento));
  }

  const app = construirServidor(repo, [
    { nome: "banco", verificar: () => bancoSaudavel(ds) },
    { nome: "rabbitmq", verificar: () => conexao.conectada },
  ]);
  await app.listen({ port: portaHttp(3003), host: "0.0.0.0" });
  logEstruturado("info", "servico_no_ar", { servico: "cinebridge-notificacoes", porta: portaHttp(3003) });
  encerrarAoReceberSinal(app, () => conexao.fechar(), () => ds.destroy());
}

iniciar().catch((e) => falharNaPartida("cinebridge-notificacoes", e));
