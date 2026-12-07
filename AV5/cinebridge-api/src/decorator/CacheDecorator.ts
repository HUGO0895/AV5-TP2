import { Papel } from "../Equipe/Enum/papel";
import Profissional from "../Equipe/Modelo/Profissional";
import Projeto from "../Projetos/Modelo/projetos";
import RecomendacaoStrategy from "../Strategy/RecomendacaoStrategy";
import DecoratorRecomendacao from "./DecoratorRecomendacao";
import { configuracao } from "../configuracao/ConfiguracaoDinamica";
import { cacheAcertos, cacheEntradas, cacheErros } from "../observabilidade/metricasApi";

export interface OpcoesCache{
    /** Validade de cada entrada em ms. Se omitido, vale a configuração dinâmica (padrão 60 s), que a governança pode alterar. */
    ttlMs?:number
    /** Máximo de entradas. Se omitido, vale a configuração dinâmica (padrão 500). */
    maxEntradas?:number
    agora?:()=>number
}

/** Guarda o resultado de requisições idênticas (mesmo projeto e mesmos candidatos) por um tempo. */
export default class CacheDecorator extends DecoratorRecomendacao{
    private entradas=new Map<string,{resultado:Map<Papel,Profissional>,em:number}>()
    private ttlFixo?:number
    private maxFixo?:number
    private agora:()=>number
    public acertos=0
    public erros=0

    constructor(strategy:RecomendacaoStrategy,opcoes:OpcoesCache={}){
        super(strategy)
        this.ttlFixo=opcoes.ttlMs
        this.maxFixo=opcoes.maxEntradas
        this.agora=opcoes.agora ?? Date.now
    }

    private get ttlMs():number{ return this.ttlFixo ?? configuracao.cacheTtlMs }
    private get maxEntradas():number{ return this.maxFixo ?? configuracao.cacheMaxEntradas }

    recomendar(projeto:Projeto,profissionais:Array<Profissional>):Map<Papel,Profissional>{
        // Cache desligado pela governança: só repassa a chamada.
        if(!configuracao.cacheAtivo) return this.strategy.recomendar(projeto,profissionais)
        const chave=CacheDecorator.chave(projeto,profissionais)
        const guardado=this.entradas.get(chave)
        if(guardado && this.agora()-guardado.em<this.ttlMs){
            this.acertos++
            cacheAcertos.inc()
            return new Map(guardado.resultado)
        }
        this.erros++
        cacheErros.inc()
        const resultado=this.strategy.recomendar(projeto,profissionais)
        this.entradas.delete(chave)
        // Cache cheio: descarta as entradas mais antigas (a ordem do Map é a de inserção).
        while(this.entradas.size>=this.maxEntradas){
            const maisAntiga=this.entradas.keys().next().value
            if(maisAntiga===undefined) break
            this.entradas.delete(maisAntiga)
        }
        this.entradas.set(chave,{resultado:new Map(resultado),em:this.agora()})
        cacheEntradas.set(this.entradas.size)
        return resultado
    }

    limpar():void{ this.entradas.clear() }

    /** Identidade da requisição: tudo o que influencia o resultado (e não o objeto em si). */
    private static chave(projeto:Projeto,profissionais:Array<Profissional>):string{
        const mapa=(m?:Map<Papel,unknown>)=>m ? Array.from(m.entries()).map(([k,v])=>[k,v]).sort((a:any,b:any)=>String(a[0]).localeCompare(String(b[0]))) : []
        return JSON.stringify({
            projeto:[projeto.getId(),projeto.tipo,projeto.genero,projeto.orcamento,projeto.prazo.getTime()],
            competencias:mapa(projeto.competencias),
            pesos:mapa(projeto.pesos),
            profissionais:profissionais.map((p)=>[p.getId(),p.precoMedio,p.disponibiliade.inicio.getTime(),p.disponibiliade.final.getTime(),p.competencias.map((c)=>[c.nome,c.nivel])]),
        })
    }
}
