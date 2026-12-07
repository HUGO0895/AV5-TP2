import { Repository } from "typeorm";
import { logEstruturado } from "./logger";
import { EventoIntegracao } from "./mensageria/dto";
import { notificacoesEntregues, notificacoesFalhas } from "./metricasDominio";
import { Notificacao } from "./persistencia/Entidades/Notificacao";

export type RepositorioNotificacoes = Pick<Repository<Notificacao>, "save" | "create" | "find">;

/** Observer: cada observador reage a um evento recebido do barramento. */
export interface ObservadorEvento {
  atualizar(evento: EventoIntegracao): Promise<void>;
}

/** Subject: recebe o evento da fila e o repassa a todos os observadores. */
export class DespachanteEventos {
  constructor(private observadores: ObservadorEvento[] = []) {}

  adicionar(observador: ObservadorEvento): void {
    this.observadores.push(observador);
  }

  async despachar(evento: EventoIntegracao): Promise<void> {
    for (const o of this.observadores) await o.atualizar(evento);
  }
}

/** Quem deve ser avisado: membros da equipe (eventos de recomendação) ou o produtor (eventos de projeto). */
export function destinatarios(evento: EventoIntegracao): string[] {
  const membros = evento.dados.membros as Array<{ nome: string }> | undefined;
  if (Array.isArray(membros) && membros.length > 0) return membros.map((m) => m.nome);
  return ["Produtor do projeto"];
}

export function descrever(evento: EventoIntegracao): string {
  const projeto = evento.dados.projetoId !== undefined ? ` (projeto ${String(evento.dados.projetoId)})` : "";
  return `${evento.tipo}${projeto}`;
}

abstract class NotificadorPersistente implements ObservadorEvento {
  protected abstract canal: Notificacao["canal"];
  constructor(protected repo: RepositorioNotificacoes) {}

  protected abstract entregar(n: Notificacao): void;

  async atualizar(evento: EventoIntegracao): Promise<void> {
    for (const destinatario of destinatarios(evento)) {
      try {
        const n = await this.repo.save(
          this.repo.create({
            eventoId: evento.id, tipoEvento: evento.tipo, origem: evento.origem, canal: this.canal, destinatario,
            mensagem: `${descrever(evento)}: notificação para ${destinatario}`, payload: evento.dados,
          })
        );
        this.entregar(n);
        notificacoesEntregues.inc({ canal: this.canal, tipo_evento: evento.tipo });
      } catch (erro) {
        notificacoesFalhas.inc({ canal: this.canal });
        throw erro;
      }
    }
  }
}

/** Simula o envio de e-mail (a integração com SMTP entraria aqui) e registra a notificação. */
export class NotificadorEmail extends NotificadorPersistente {
  protected canal = "EMAIL" as const;
  protected entregar(n: Notificacao): void {
    logEstruturado("info", "email_enviado", { observador: "NOTIFICADOR-EMAIL", notificacaoId: n.id, destinatario: n.destinatario, tipoEvento: n.tipoEvento });
  }
}

/** Mensagem interna para os demais serviços/painel da plataforma. */
export class NotificadorInterno extends NotificadorPersistente {
  protected canal = "INTERNA" as const;
  protected entregar(n: Notificacao): void {
    logEstruturado("info", "mensagem_interna", { observador: "NOTIFICADOR-INTERNO", notificacaoId: n.id, destinatario: n.destinatario, tipoEvento: n.tipoEvento });
  }
}
