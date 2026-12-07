import { randomUUID } from "crypto";
import type ConexaoRabbit from "../mensageria/Conexao";
import { logEstruturado } from "../logger";
import { configuracaoRecebida } from "./metricas";
import { amostrador } from "./tracing";

/** Exchange (fanout) onde o cinebridge-governanca publica as mudanças de configuração: todas as instâncias recebem. */
export const EXCHANGE_CONFIGURACAO = "cinebridge.configuracao";

export type MensagemConfiguracao =
  | { tipo: "estrategia"; estrategia: string | null; motivo?: string; origem?: string; emitidoEm?: string }
  | { tipo: "cache"; ttlMs?: number; maxEntradas?: number; ativo?: boolean; motivo?: string; origem?: string; emitidoEm?: string }
  | { tipo: "amostragem"; razao: number; motivo?: string; origem?: string; emitidoEm?: string };

export type Tratadores = { [K in MensagemConfiguracao["tipo"]]?: (mensagem: Extract<MensagemConfiguracao, { tipo: K }>) => void | Promise<void> };

/** Valida e despacha uma mensagem para o tratador do seu tipo. Devolve false se for inválida ou se ninguém a trata aqui. */
export async function processarMensagemConfiguracao(conteudo: unknown, tratadores: Tratadores): Promise<boolean> {
  if (!conteudo || typeof conteudo !== "object") return false;
  const mensagem = conteudo as MensagemConfiguracao;
  const tratador = tratadores[mensagem.tipo] as ((m: MensagemConfiguracao) => void | Promise<void>) | undefined;
  if (!tratador) return false;
  configuracaoRecebida.inc({ tipo: mensagem.tipo });
  await tratador(mensagem);
  return true;
}

/**
 * Cada instância do serviço cria a sua própria fila exclusiva ("configuracao.<servico>.<id>") ligada ao exchange,
 * assim uma mudança chega a TODAS as réplicas (inclusive às que a governança subir depois).
 * A amostragem de traces é tratada aqui para todos os serviços; os demais tipos pelos `tratadores` de cada um.
 */
export async function iniciarConfiguracaoRemota(conexao: ConexaoRabbit, servico: string, tratadores: Tratadores = {}): Promise<void> {
  const canal = await conexao.novoCanal();
  await canal.assertExchange(EXCHANGE_CONFIGURACAO, "fanout", { durable: true });
  const fila = `configuracao.${servico}.${randomUUID().slice(0, 8)}`;
  await canal.assertQueue(fila, { exclusive: true, autoDelete: true, durable: false });
  await canal.bindQueue(fila, EXCHANGE_CONFIGURACAO, "");

  const todos: Tratadores = {
    amostragem: (m) => {
      amostrador.definir(m.razao);
      logEstruturado("info", "amostragem_traces_alterada", { razao: amostrador.valor, motivo: m.motivo });
    },
    ...tratadores,
  };
  await canal.consume(
    fila,
    async (msg) => {
      if (!msg) return;
      try {
        await processarMensagemConfiguracao(JSON.parse(msg.content.toString("utf8")), todos);
      } catch (erro) {
        logEstruturado("error", "configuracao_invalida", { erro: String(erro) });
      }
    },
    { noAck: true }
  );
  logEstruturado("info", "configuracao_remota_ativa", { fila });
}
