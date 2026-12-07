/** Contratos das mensagens que este serviço recebe e publica (JSON puro). Cada serviço mantém a sua cópia. */

/** Corpo de { acao: "registrar" } na fila "consulta-projetos" e do REST POST /projetos. */
export interface ProjetoRegistroDTO {
  id: number;
  genero: string;
  tipo: string;
  duracaoMin: number;
  orcamento: number;
  prazo: string;
  estrategia?: string;
  competencias?: Record<string, Array<{ nome: string; nivel: number }>>;
  pesos?: Record<string, number>;
  detalhes?: Record<string, unknown>;
}

/** Envelope dos eventos da fila "eventos-projetos". */
export interface EventoIntegracao {
  id: string;
  tipo: string;
  origem: string;
  ocorridoEm: string;
  dados: Record<string, unknown>;
}
