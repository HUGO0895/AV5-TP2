/** Envelope dos eventos recebidos em "eventos-projetos" e "eventos-recomendacao" (JSON puro). */
export interface EventoIntegracao {
  id: string;
  tipo: string;
  origem: string;
  ocorridoEm: string;
  dados: Record<string, unknown>;
}
