/**
 * Contrato da fila "consulta-profissionais" (JSON puro: datas em ISO). A cinebridge-api mantém a sua própria
 * cópia deste formato: os serviços não compartilham código, só o contrato das mensagens.
 */

export interface ConsultaProfissionaisDTO {
  /** Sem `ids`, devolve todos os profissionais. */
  ids?: string[];
}

export interface AvaliacaoDTO {
  notaDoProfissional: number;
  comentario: string;
  data: string;
  papel: string;
  projeto: { id: string; genero: string; duracaoMin: number; orcamento: number; prazo: string; tipo: string } | null;
}

export interface ProfissionalDTO {
  id: string;
  nome: string;
  competencias: Array<{ nome: string; nivel: number }>;
  disponibilidade: { inicio: string; final: string };
  precoMedio: number;
  avaliacoes: AvaliacaoDTO[];
}
