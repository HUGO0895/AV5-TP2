import Equipe from "../Equipe/Modelo/equipe"

export const TiposEvento = {
    RECOMENDACAO: "Recomendação de Equipe",
    CONVITE_ACEITO: "Convite Aceito",
    CONVITE_RECUSADO: "Convite Recusado",
    MEMBRO_SUBSTITUIDO: "Membro Substituído",
    EQUIPE_CONFIRMADA: "Equipe Confirmada",
} as const

export default class EventoRecomendacao{
    tipo:string
    dados:Equipe
    origem:string
    detalhes?:Record<string,unknown>
    /** Projeto a que o evento se refere (preenchido pelo SistemaRecomendacao ao notificar). */
    projetoId?:string
    constructor(tipo:string,dados:Equipe,origem:string,detalhes?:Record<string,unknown>){
           this.tipo=tipo
           this.origem=origem
           this.dados=dados
           this.detalhes=detalhes
    }
}
