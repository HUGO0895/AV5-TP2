/** Projetos de demonstração (ids 1..10), os mesmos que o cinebridge-profissionais cita nas avaliações do seu seed. */
export interface ProjetoSeed { id: number; genero: string; duracaoMin: number; orcamento: number; prazo: Date; tipo: string }

const GENEROS = ["COMEDIA", "AÇÃO", "TERROR", "DRAMA"];
const TIPOS = ["FICÇÃO", "DOCUMENTARIO", "ANIMAÇÃO", "PUBLICITARIO"];

export function projetosSeed(quantidade = 10): ProjetoSeed[] {
  return Array.from({ length: quantidade }, (_, i) => ({
    id: i + 1,
    genero: GENEROS[i % GENEROS.length],
    duracaoMin: 60 + (i % 6) * 15,
    orcamento: 150000 + i * 100000,
    prazo: new Date(2026, i % 12, (i % 27) + 1),
    tipo: TIPOS[i % TIPOS.length],
  }));
}
