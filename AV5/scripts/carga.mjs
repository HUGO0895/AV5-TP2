/**
 * Gerador de carga para encher os dashboards do Grafana com dados reais.
 *
 * Uso:  node scripts/carga.mjs [segundos=120] [requisicoes_por_segundo=5]
 *
 * Alterna recomendações (com projetos repetidos, para o cache esquentar), convites aceitos/recusados e
 * confirmação de equipes, usando os exemplos da pasta exemplos/. Ctrl+C encerra.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "exemplos");
const API = process.env.API_URL ?? "http://localhost:3000";
const segundos = Number(process.argv[2] ?? 120);
const porSegundo = Number(process.argv[3] ?? 5);
const modelos = ["projeto", "documentario", "animacao", "publicitario"].map((n) => JSON.parse(readFileSync(join(raiz, `${n}.json`), "utf8")));
const estrategias = ["similiaridadecosseno", "filtragemcolaborativa", "regrasdeorcamento"];
const cabecalho = { "content-type": "application/json" };
const estat = { ok: 0, erro: 0, convites: 0 };

const post = async (rota, corpo) => {
  try {
    const r = await fetch(`${API}${rota}`, { method: "POST", headers: cabecalho, body: JSON.stringify(corpo) });
    r.ok ? estat.ok++ : estat.erro++;
    return r.ok ? await r.json() : undefined;
  } catch { estat.erro++; return undefined; }
};

async function ciclo(i) {
  const base = modelos[i % modelos.length];
  // ids repetidos fazem o cache acertar; a cada 5ª requisição usa um id novo (erro de cache).
  const id = i % 5 === 0 ? 5000 + i : 1 + (i % modelos.length);
  const corpo = { ...base, id, estrategia: estrategias[i % 2] };
  const rec = await post("/", corpo);
  if (!rec || i % 3 !== 0) return;
  // responde os convites de toda a equipe (aceita, e recusa um membro de vez em quando)
  const equipe = Object.fromEntries(rec.Recomendacao.membrosEquipe.map((m) => [m.papel, { profissionalId: m.profissional.id, confirmado: false }]));
  for (const m of rec.Recomendacao.membrosEquipe) {
    const aceito = !(i % 7 === 0 && m === rec.Recomendacao.membrosEquipe[0]);
    const r = await post("/convites/responder", { ...corpo, equipe, papel: m.papel, aceito });
    estat.convites++;
    if (r) for (const x of r.Recomendacao.membrosEquipe) if (equipe[x.papel]) equipe[x.papel] = { profissionalId: x.profissional.id, confirmado: x.confirmado };
  }
}

console.log(`Gerando carga em ${API}: ${porSegundo} req/s por ${segundos} s (Ctrl+C para parar)`);
const fim = Date.now() + segundos * 1000;
let n = 0;
const relatorio = setInterval(() => console.log(`  ok=${estat.ok} erros=${estat.erro} convites=${estat.convites}`), 10_000);
while (Date.now() < fim) {
  const inicio = Date.now();
  await Promise.all(Array.from({ length: porSegundo }, () => ciclo(n++)));
  await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - inicio))));
}
clearInterval(relatorio);
console.log(`Concluído: ok=${estat.ok} erros=${estat.erro} convites=${estat.convites}`);
