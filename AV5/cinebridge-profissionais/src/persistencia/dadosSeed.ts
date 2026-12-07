/**
 * Dados de demonstração determinísticos. Cada avaliação cita um projeto (ids 1..10) e guarda uma cópia
 * dos dados dele: o serviço de projetos tem os mesmos 10 projetos no seu próprio seed.
 */
export interface ProjetoSeed { id: number; genero: string; duracaoMin: number; orcamento: number; prazo: Date; tipo: string }

const GENEROS = ["COMEDIA", "AÇÃO", "TERROR", "DRAMA"];
const TIPOS = ["FICÇÃO", "DOCUMENTARIO", "ANIMAÇÃO", "PUBLICITARIO"];
const PAPEIS = ["DIRETOR", "DIRETOR DE FOTOGRAFIA", "SONOPLASTA", "EDITOR", "ROTEIRISTA", "EFEITOS VISUAIS"];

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

export const COMPETENCIAS_SEED = ["Direção", "Roteiro", "Edição", "Fotografia", "Som", "Efeitos Visuais", "Produção", "Animação 3D", "Maquiagem", "Continuidade"];

const PRIMEIROS_NOMES = ["Ana", "Carlos", "Fernanda", "João", "Mariana", "Rafael", "Juliana", "Lucas", "Beatriz", "Pedro", "Camila", "Gustavo", "Larissa", "Thiago", "Patrícia", "Bruno", "Aline", "Diego", "Renata", "Marcelo", "Isabela", "Rodrigo", "Vanessa", "Fábio", "Letícia", "André", "Priscila", "Eduardo", "Tatiane", "Vinícius", "Gabriela", "Felipe"];
const SOBRENOMES = ["Souza", "Lima", "Costa", "Almeida", "Ribeiro", "Martins", "Pereira", "Oliveira", "Fernandes", "Carvalho", "Gomes", "Barbosa", "Rocha", "Dias", "Teixeira", "Nascimento", "Araújo", "Melo", "Cardoso", "Correia"];
const COMENTARIOS = ["Excelente entrega, superou as expectativas.", "Bom trabalho, mas atrasou um pouco o cronograma.", "Profissional muito dedicado e atencioso aos detalhes.", "Entrega dentro do prazo, qualidade satisfatória.", "Ótima comunicação durante todo o projeto.", "Trabalho competente, recontrataria sem dúvidas."];

export interface ProfissionalSeed {
  nome: string; disponibilidadeInicio: Date; disponibilidadeFinal: Date; precoMedio: number;
  competencias: Array<{ nome: string; nivel: number }>;
  avaliacoes: Array<{ nota: number; comentario: string; papel: string; projetoId: number }>;
}

export function profissionaisSeed(quantidade = 32): ProfissionalSeed[] {
  return Array.from({ length: quantidade }, (_, i) => {
    const mes = i % 12;
    return {
      nome: `${PRIMEIROS_NOMES[i % PRIMEIROS_NOMES.length]} ${SOBRENOMES[(i * 3 + 1) % SOBRENOMES.length]}`,
      disponibilidadeInicio: new Date(2026, mes, 1),
      disponibilidadeFinal: new Date(2026, mes + 6, 28),
      precoMedio: 3000 + (i % 10) * 700,
      competencias: [
        { nome: COMPETENCIAS_SEED[i % COMPETENCIAS_SEED.length], nivel: (i % 5) + 1 },
        { nome: COMPETENCIAS_SEED[(i + 3) % COMPETENCIAS_SEED.length], nivel: ((i + 2) % 5) + 1 },
      ],
      avaliacoes: Array.from({ length: 5 }, (_, j) => ({
        nota: 1 + ((i + j) % 5), comentario: COMENTARIOS[(i + j) % COMENTARIOS.length], papel: PAPEIS[(i + j) % PAPEIS.length], projetoId: ((i + j) % 10) + 1,
      })),
    };
  });
}
