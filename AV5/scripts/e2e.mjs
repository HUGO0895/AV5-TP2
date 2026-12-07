/**
 * Teste de ponta a ponta (passo 7 da atividade): exercita o sistema containerizado pela API HTTP e confere
 * os efeitos assíncronos nos demais serviços (RabbitMQ -> profissionais, projetos, notificações e histórico).
 *
 * Atividade 5: confere também a observabilidade (métricas, Prometheus, Loki, Jaeger, Grafana) e a governança
 * (mudança de estratégia e de cache em tempo de execução, sem reiniciar nada).
 *
 * Uso:  node scripts/e2e.mjs   (serviços em localhost; sobrescreva com API_URL, PROFISSIONAIS_URL, PROJETOS_URL,
 *       NOTIFICACOES_URL, GOVERNANCA_URL, PROMETHEUS_URL, LOKI_URL, JAEGER_URL, GRAFANA_URL, RABBITMQ_API_URL)
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const URLS = {
  api: process.env.API_URL ?? "http://localhost:3000",
  profissionais: process.env.PROFISSIONAIS_URL ?? "http://localhost:3001",
  projetos: process.env.PROJETOS_URL ?? "http://localhost:3002",
  notificacoes: process.env.NOTIFICACOES_URL ?? "http://localhost:3003",
};
const OBS = {
  governanca: process.env.GOVERNANCA_URL ?? "http://localhost:3004",
  prometheus: process.env.PROMETHEUS_URL ?? "http://localhost:9090",
  loki: process.env.LOKI_URL ?? "http://localhost:3100",
  jaeger: process.env.JAEGER_URL ?? "http://localhost:16686",
  grafana: process.env.GRAFANA_URL ?? "http://localhost:3005",
  rabbit: process.env.RABBITMQ_API_URL ?? "http://localhost:15672",
};
const basico = (usuario, senha) => ({ authorization: `Basic ${Buffer.from(`${usuario}:${senha}`).toString("base64")}` });

let falhas = 0;
const ok = (cond, msg, detalhe = "") => {
  console.log(`${cond ? "  [OK]   " : "  [FALHA]"} ${msg}${detalhe ? "  -> " + detalhe : ""}`);
  if (!cond) falhas++;
};
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, init) {
  const r = await fetch(url, init);
  const texto = await r.text();
  try { return { status: r.status, corpo: JSON.parse(texto) }; } catch { return { status: r.status, corpo: texto }; }
}

/** Repete a consulta até a condição valer (as filas são assíncronas). */
async function aguardar(consulta, condicao, tentativas = 20, esperaMs = 500) {
  let v = await consulta();
  for (let i = 0; i < tentativas && !condicao(v); i++) { await dormir(esperaMs); v = await consulta(); }
  return v;
}

async function main() {
  console.log("1) Health checks");
  for (const [nome, base] of Object.entries(URLS)) {
    const r = await aguardar(() => json(`${base}/health`).catch(() => ({ status: 0, corpo: null })), (x) => x.status === 200, 60, 2000);
    ok(r.status === 200, `${nome} /health`, JSON.stringify(r.corpo?.dependencias ?? r.corpo));
  }

  console.log("2) Cadastro de profissionais (cinebridge-profissionais)");
  const profs = await json(`${URLS.profissionais}/profissionais`);
  ok(profs.status === 200 && profs.corpo.length > 0, "GET /profissionais", `${profs.corpo.length} profissionais`);

  console.log("3) Recomendação (api -> RabbitMQ -> profissionais; api -> RabbitMQ -> projetos)");
  const projetoId = 1;
  const corpo = JSON.parse(readFileSync(join(__dirname, "..", "exemplos", "projeto.json"), "utf8"));
  corpo.id = projetoId;
  const rec = await json(`${URLS.api}/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  ok(rec.status === 200, "POST / responde 200", rec.status === 200 ? "" : JSON.stringify(rec.corpo));
  const membros = rec.corpo?.Recomendacao?.membrosEquipe ?? [];
  ok(membros.length === 3, "equipe recomendada com 3 papéis", membros.map((m) => `${m.papel}=${m.profissional?.nome}`).join(", "));
  ok(rec.corpo?.degradado === false, "profissionais obtidos pela fila (sem fallback de cache)");
  ok(rec.corpo?.projetoRegistrado === true, "projeto registrado no serviço de projetos");
  ok(rec.corpo?.persistida === true, "recomendação persistida no recomendacoes-db");

  console.log("4) Efeitos assíncronos");
  const proj = await aguardar(() => json(`${URLS.projetos}/projetos/${projetoId}`), (x) => x.status === 200 && x.corpo?.dados?.estrategia);
  ok(proj.status === 200 && proj.corpo?.dados?.estrategia === corpo.estrategia, "projeto gravado em projetos-db", `estrategia=${proj.corpo?.dados?.estrategia}`);
  const hist = await json(`${URLS.api}/recomendacoes?projetoId=${projetoId}`);
  ok(hist.status === 200 && hist.corpo.some((h) => h.operacao === "RECOMENDACAO" && h.profissionais.length === 3), "histórico em recomendacoes-db", `${hist.corpo.length} registro(s)`);
  const notifs = await aguardar(() => json(`${URLS.notificacoes}/notificacoes?limite=200`), (x) => x.corpo.some?.((n) => n.tipoEvento === "Recomendação de Equipe"));
  const tipos = (t, canal) => notifs.corpo.filter((n) => n.tipoEvento === t && n.canal === canal).length;
  ok(tipos("Recomendação de Equipe", "EMAIL") >= 3, "e-mails da recomendação (um por membro)", String(tipos("Recomendação de Equipe", "EMAIL")));
  ok(tipos("Recomendação de Equipe", "INTERNA") >= 3, "mensagens internas da recomendação", String(tipos("Recomendação de Equipe", "INTERNA")));
  ok(notifs.corpo.some((n) => n.tipoEvento === "PROJETO_CRIADO" || n.tipoEvento === "PROJETO_ATUALIZADO"), "evento de projeto virou notificação");

  console.log("5) Ciclo de vida de projeto (projetos -> eventos-projetos -> notificações)");
  const novoId = 100000 + Math.floor(Math.random() * 800000);
  const novo = await json(`${URLS.projetos}/projetos`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: novoId, genero: "DRAMA", tipo: "FICÇÃO", duracaoMin: 90, orcamento: 200000, prazo: "2027-01-10T00:00:00.000Z" }),
  });
  ok(novo.status === 201, "POST /projetos cria o projeto", `id=${novoId}`);
  const fim = await json(`${URLS.projetos}/projetos/${novoId}/finalizar`, { method: "POST" });
  ok(fim.status === 200 && fim.corpo.status === "FINALIZADO", "POST /projetos/:id/finalizar");
  const n2 = await aguardar(() => json(`${URLS.notificacoes}/notificacoes?limite=200`), (x) => x.corpo.filter((n) => n.payload?.projetoId === novoId).length >= 4);
  const doProjeto = n2.corpo.filter((n) => n.payload?.projetoId === novoId).map((n) => n.tipoEvento);
  ok(doProjeto.includes("PROJETO_CRIADO") && doProjeto.includes("PROJETO_FINALIZADO"), "notificações de criação e finalização", [...new Set(doProjeto)].join(", "));

  console.log("6) Observabilidade (métricas, Prometheus, Loki, Jaeger, Grafana)");
  const esperadas = {
    api: "cinebridge_recomendacao_duracao_segundos_count",
    profissionais: "cinebridge_profissionais_por_especialidade",
    projetos: "cinebridge_projetos_ativos",
    notificacoes: "cinebridge_notificacoes_entregues_total",
    governanca: "cinebridge_governanca_acoes_total",
  };
  for (const [nome, base] of Object.entries({ ...URLS, governanca: OBS.governanca })) {
    const m = await json(`${base}/metrics`);
    const texto = typeof m.corpo === "string" ? m.corpo : "";
    ok(m.status === 200 && texto.includes("nodejs_heap_size_used_bytes") && texto.includes("cinebridge_http_requisicoes_total"), `${nome} /metrics (HTTP + heap)`);
    ok(texto.includes(esperadas[nome]), `${nome} expõe a métrica de domínio`, esperadas[nome]);
  }
  const alvos = await aguardar(() => json(`${OBS.prometheus}/api/v1/targets`).catch(() => ({ corpo: {} })),
    (x) => (x.corpo?.data?.activeTargets ?? []).filter((a) => a.labels?.job?.startsWith("cinebridge-") && a.health === "up").length >= 5, 30, 2000);
  const ativos = alvos.corpo?.data?.activeTargets ?? [];
  ok(ativos.filter((a) => a.labels?.job?.startsWith("cinebridge-") && a.health === "up").length >= 5, "Prometheus coleta os 5 serviços", ativos.filter((a) => a.health === "up").map((a) => a.labels.job).join(", "));
  ok(["rabbitmq", "cadvisor"].every((j) => ativos.some((a) => a.labels?.job === j && a.health === "up")), "Prometheus coleta RabbitMQ e cAdvisor");
  const consulta = async (q) => (await json(`${OBS.prometheus}/api/v1/query?query=${encodeURIComponent(q)}`)).corpo?.data?.result ?? [];
  const recs = await aguardar(() => consulta("sum(cinebridge_recomendacoes_geradas_total)"), (r) => r.length > 0 && Number(r[0].value[1]) > 0, 30, 2000);
  ok(recs.length > 0 && Number(recs[0].value[1]) > 0, "métrica de negócio chegou ao Prometheus (recomendações geradas)", recs[0]?.value?.[1]);
  const cpu = await aguardar(() => consulta('count(container_cpu_usage_seconds_total{container_label_com_docker_compose_service=~"cinebridge-.*"})'), (r) => r.length > 0, 30, 2000);
  ok(cpu.length > 0, "cAdvisor entrega CPU por container (rótulo do compose)");

  const agoraNs = BigInt(Date.now()) * 1_000_000n;
  const logs = await aguardar(() => json(`${OBS.loki}/loki/api/v1/query_range?query=${encodeURIComponent('{servico="cinebridge-api"} | json')}&limit=5&start=${agoraNs - 600_000_000_000n}&end=${agoraNs}`).catch(() => ({ corpo: {} })),
    (x) => (x.corpo?.data?.result ?? []).length > 0, 30, 2000);
  const linhaLog = logs.corpo?.data?.result?.[0]?.values?.[0]?.[1];
  ok(!!linhaLog, "Loki recebeu os logs JSON da API", linhaLog ? linhaLog.slice(0, 80) : "");

  const traces = await aguardar(async () => {
    const r = await json(`${OBS.jaeger}/api/traces?service=cinebridge-api&limit=30&lookback=1h`).catch(() => ({ corpo: {} }));
    return (r.corpo?.data ?? []).map((tr) => new Set(Object.values(tr.processes ?? {}).map((p) => p.serviceName)));
  }, (lista) => lista.some((s) => s.has("cinebridge-api") && s.has("cinebridge-profissionais")), 30, 2000);
  const completo = traces.find((s) => s.has("cinebridge-api") && s.has("cinebridge-profissionais"));
  ok(!!completo, "Jaeger mostra UM trace atravessando API → RabbitMQ → profissionais", completo ? [...completo].join(" → ") : `${traces.length} trace(s) sem os 2 serviços`);

  const auth = basico("admin", process.env.GRAFANA_SENHA ?? "cinebridge");
  const dash = await json(`${OBS.grafana}/api/search?tag=cinebridge`, { headers: auth });
  const titulos = (Array.isArray(dash.corpo) ? dash.corpo : []).map((d) => d.title);
  ok(["Saúde Operacional", "Inteligência de Negócio", "Evolução Dinâmica"].every((t) => titulos.includes(t)), "Grafana com os 3 dashboards provisionados", titulos.join(", "));
  const fontes = await json(`${OBS.grafana}/api/datasources`, { headers: auth });
  ok(["prometheus", "loki", "jaeger"].every((u) => (fontes.corpo ?? []).some?.((d) => d.uid === u)), "Grafana com as fontes Prometheus, Loki e Jaeger");

  console.log("7) Governança: mudar o comportamento em tempo de execução (sem reiniciar)");
  const gov = await json(`${OBS.governanca}/health`);
  ok(gov.status === 200, "cinebridge-governanca /health");
  const aud = await json(`${OBS.governanca}/auditoria`);
  ok(aud.status === 200 && Array.isArray(aud.corpo), "GET /auditoria (log de auditoria das decisões)", `${aud.corpo.length} registro(s)`);

  const publicar = (mensagem) => json(`${OBS.rabbit}/api/exchanges/%2F/cinebridge.configuracao/publish`, {
    method: "POST", headers: { "content-type": "application/json", ...basico(process.env.RABBITMQ_USER ?? "guest", process.env.RABBITMQ_PASS ?? "guest") },
    body: JSON.stringify({ properties: {}, routing_key: "", payload: JSON.stringify(mensagem), payload_encoding: "string" }),
  });
  const metrica = async (nome) => { const m = await json(`${URLS.api}/metrics`); return typeof m.corpo === "string" ? m.corpo : ""; };
  const recomendar = () => json(`${URLS.api}/`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...corpo, id: projetoId, estrategia: "similiaridadecosseno" }) });

  const pub = await publicar({ tipo: "estrategia", estrategia: "regrasdeorcamento", motivo: "e2e", origem: "e2e" });
  ok(pub.status === 200 && pub.corpo?.routed === true, "ordem de troca de estratégia roteada às instâncias da API");
  const trocada = await aguardar(metrica, (m) => m.includes('cinebridge_config_estrategia_forcada{estrategia="regrasdeorcamento"} 1'), 20, 500);
  ok(trocada.includes('cinebridge_config_estrategia_forcada{estrategia="regrasdeorcamento"} 1'), "API aplicou a estratégia imposta");
  const forcada = await recomendar();
  ok(forcada.status === 200, "recomendação continua funcionando com a estratégia rápida");
  const depois = await metrica();
  ok(depois.includes('cinebridge_recomendacoes_total{algoritmo="regrasdeorcamento",operacao="recomendacao",resultado="ok"}'), "pedido de similiaridadecosseno foi atendido por regrasdeorcamento");
  await publicar({ tipo: "estrategia", estrategia: null, motivo: "e2e: restaurar", origem: "e2e" });
  const liberada = await aguardar(metrica, (m) => m.includes('cinebridge_config_estrategia_forcada{estrategia="nenhuma"} 1'), 20, 500);
  ok(liberada.includes('cinebridge_config_estrategia_forcada{estrategia="nenhuma"} 1'), "estratégia liberada (volta ao que o pedido informar)");

  await publicar({ tipo: "cache", ttlMs: 120000, maxEntradas: 1000, motivo: "e2e", origem: "e2e" });
  const cacheNovo = await aguardar(metrica, (m) => /cinebridge_config_cache_ttl_ms(\{[^}]*\})? 120000/.test(m), 20, 500);
  ok(/cinebridge_config_cache_ttl_ms(\{[^}]*\})? 120000/.test(cacheNovo), "cache da API reconfigurado (TTL 120 s, 1000 entradas)");
  await publicar({ tipo: "cache", ttlMs: 60000, maxEntradas: 500, motivo: "e2e: restaurar", origem: "e2e" });

  const logsConfig = await aguardar(() => json(`${OBS.loki}/loki/api/v1/query_range?query=${encodeURIComponent('{servico="cinebridge-api"} |= "configuracao_alterada"')}&limit=5&start=${BigInt(Date.now() - 600_000) * 1_000_000n}&end=${BigInt(Date.now()) * 1_000_000n}`).catch(() => ({ corpo: {} })),
    (x) => (x.corpo?.data?.result ?? []).length > 0, 30, 2000);
  ok((logsConfig.corpo?.data?.result ?? []).length > 0, "mudança de configuração ficou registrada nos logs (Loki)");

  console.log(falhas === 0 ? "\nTodos os testes passaram." : `\n${falhas} verificação(ões) falharam.`);
  process.exit(falhas === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
