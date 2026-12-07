#!/usr/bin/env python3
"""Gera os 3 dashboards do Grafana (JSON) em ./dashboards. Edite aqui e rode:  python3 gerar_dashboards.py
Os arquivos gerados são os que o Grafana carrega por provisionamento (veja provisioning/dashboards)."""
import json, os

PROM = {"type": "prometheus", "uid": "prometheus"}
LOKI = {"type": "loki", "uid": "loki"}
SAIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dashboards")

VERDE, AMARELO, VERMELHO = "green", "yellow", "red"


def passos(*pares):
    """passos((None,'green'),(2,'red')) -> thresholds do Grafana."""
    return {"mode": "absolute", "steps": [{"color": c, "value": v} for v, c in pares]}


class Painel:
    def __init__(self, titulo):
        self.id = 0
        self.titulo = titulo
        self.paineis = []
        self.y = 0
        self.proximo_id = 1

    def _add(self, p, x, y, w, h):
        p["id"] = self.proximo_id
        self.proximo_id += 1
        p["gridPos"] = {"x": x, "y": y, "w": w, "h": h}
        self.paineis.append(p)

    @staticmethod
    def _alvos(consultas, ds):
        return [{"datasource": ds, "expr": e, "legendFormat": l, "refId": chr(65 + i), "range": True, "instant": False} for i, (e, l) in enumerate(consultas)]

    def linha(self, titulo, y):
        self._add({"type": "row", "title": titulo, "collapsed": False, "panels": []}, 0, y, 24, 1)

    def serie(self, titulo, consultas, x, y, w=8, h=8, unidade=None, limiares=None, minimo=None, descricao=None, empilhar=False, estilo_limiar="line"):
        defaults = {"unit": unidade, "custom": {"lineWidth": 2, "fillOpacity": 15 if empilhar else 8, "showPoints": "never", "spanNulls": True,
                                                "stacking": {"mode": "normal" if empilhar else "none"}, "thresholdsStyle": {"mode": estilo_limiar if limiares else "off"}}}
        if limiares:
            defaults["thresholds"] = limiares
        if minimo is not None:
            defaults["min"] = minimo
        self._add({"type": "timeseries", "title": titulo, "description": descricao or "", "datasource": PROM, "targets": self._alvos(consultas, PROM),
                   "fieldConfig": {"defaults": defaults, "overrides": []},
                   "options": {"legend": {"displayMode": "table", "placement": "bottom", "calcs": ["lastNotNull", "max"]}, "tooltip": {"mode": "multi", "sort": "desc"}}}, x, y, w, h)

    def numero(self, titulo, consulta, x, y, w=4, h=4, unidade=None, limiares=None, descricao=None, decimais=None, calc="lastNotNull"):
        defaults = {"unit": unidade, "thresholds": limiares or passos((None, VERDE))}
        if decimais is not None:
            defaults["decimals"] = decimais
        self._add({"type": "stat", "title": titulo, "description": descricao or "", "datasource": PROM, "targets": self._alvos([(consulta, "")], PROM),
                   "fieldConfig": {"defaults": defaults, "overrides": []},
                   "options": {"colorMode": "background", "graphMode": "area", "textMode": "value", "reduceOptions": {"calcs": [calc], "fields": "", "values": False}}}, x, y, w, h)

    def pizza(self, titulo, consulta, legenda, x, y, w=8, h=8):
        self._add({"type": "piechart", "title": titulo, "datasource": PROM, "targets": [{"datasource": PROM, "expr": consulta, "legendFormat": legenda, "refId": "A", "instant": True, "range": False}],
                   "fieldConfig": {"defaults": {"unit": "short"}, "overrides": []},
                   "options": {"pieType": "donut", "legend": {"displayMode": "table", "placement": "right", "values": ["value", "percent"]}, "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}, "displayLabels": ["name"]}}, x, y, w, h)

    def barras(self, titulo, consulta, legenda, x, y, w=8, h=8, unidade="short"):
        self._add({"type": "bargauge", "title": titulo, "datasource": PROM, "targets": [{"datasource": PROM, "expr": consulta, "legendFormat": legenda, "refId": "A", "instant": True, "range": False}],
                   "fieldConfig": {"defaults": {"unit": unidade, "min": 0, "thresholds": passos((None, "blue"))}, "overrides": []},
                   "options": {"orientation": "horizontal", "displayMode": "gradient", "showUnfilled": True, "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}}}, x, y, w, h)

    def tabela(self, titulo, consulta, x, y, w=8, h=8):
        self._add({"type": "table", "title": titulo, "datasource": PROM, "targets": [{"datasource": PROM, "expr": consulta, "format": "table", "instant": True, "range": False, "refId": "A"}],
                   "fieldConfig": {"defaults": {}, "overrides": []}, "options": {"showHeader": True},
                   "transformations": [{"id": "organize", "options": {"excludeByName": {"Time": True}}}]}, x, y, w, h)

    def logs(self, titulo, consulta, x, y, w=24, h=9):
        self._add({"type": "logs", "title": titulo, "datasource": LOKI, "targets": [{"datasource": LOKI, "expr": consulta, "queryType": "range", "refId": "A"}],
                   "options": {"showTime": True, "wrapLogMessage": True, "prettifyLogMessage": True, "enableLogDetails": True, "sortOrder": "Descending", "dedupStrategy": "none"}}, x, y, w, h)

    def estados(self, titulo, consulta, legenda, x, y, w=24, h=5):
        self._add({"type": "state-timeline", "title": titulo, "datasource": PROM, "targets": self._alvos([(consulta, legenda)], PROM),
                   "fieldConfig": {"defaults": {"custom": {"fillOpacity": 80}, "mappings": [{"type": "value", "options": {"0": {"text": "inativa", "color": "transparent"}, "1": {"text": "ATIVA", "color": "orange"}}}],
                                                "thresholds": passos((None, "transparent"), (1, "orange"))}, "overrides": []},
                   "options": {"showValue": "never", "legend": {"showLegend": True}, "mergeValues": True}}, x, y, w, h)

    def salvar(self, arquivo, uid, descricao, tags, anotacoes=None, janela="now-30m"):
        doc = {
            "uid": uid, "title": self.titulo, "description": descricao, "tags": ["cinebridge"] + tags, "timezone": "browser",
            "schemaVersion": 39, "version": 1, "editable": True, "graphTooltip": 1, "refresh": "10s",
            "time": {"from": janela, "to": "now"}, "timepicker": {"refresh_intervals": ["5s", "10s", "30s", "1m", "5m"]},
            "annotations": {"list": [{"builtIn": 1, "datasource": {"type": "grafana", "uid": "-- Grafana --"}, "enable": True, "hide": True, "iconColor": "rgba(0, 211, 255, 1)", "name": "Annotations & Alerts", "type": "dashboard"}] + (anotacoes or [])},
            "links": [
                {"title": "Saúde Operacional", "type": "link", "url": "/d/cinebridge-saude", "icon": "dashboard"},
                {"title": "Inteligência de Negócio", "type": "link", "url": "/d/cinebridge-negocio", "icon": "dashboard"},
                {"title": "Evolução Dinâmica", "type": "link", "url": "/d/cinebridge-evolucao", "icon": "dashboard"},
                {"title": "Jaeger (traces)", "type": "link", "url": "http://localhost:16686", "targetBlank": True, "icon": "external link"},
            ],
            "panels": self.paineis, "templating": {"list": []},
        }
        os.makedirs(SAIDA, exist_ok=True)
        with open(os.path.join(SAIDA, arquivo), "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=2)
            f.write("\n")


SVC = 'servico=~"cinebridge-(api|profissionais|projetos|notificacoes)"'
COMPOSE = 'container_label_com_docker_compose_project="cinebridge", container_label_com_docker_compose_service=~"cinebridge-.*"'
SVC_CPU = "container_label_com_docker_compose_service"

# ------------------------------------------------------------------------------------------------ 1. Saúde Operacional
d = Painel("Saúde Operacional")
d.linha("Visão geral (alertas visuais: verde = saudável, amarelo = atenção, vermelho = crítico)", 0)
d.numero("Serviços no ar", f'sum(up{{{SVC}}})', 0, 1, 4, 4, limiares=passos((None, VERMELHO), (3, AMARELO), (4, VERDE)), descricao="Instâncias dos 4 microsserviços respondendo ao scrape do Prometheus (réplicas contam).", decimais=0)
d.numero("Taxa de erros (5xx)", f'sum(rate(cinebridge_http_erros_total{{status=~"5.."}}[2m])) / clamp_min(sum(rate(cinebridge_http_requisicoes_total[2m])), 1e-9)', 4, 1, 4, 4, unidade="percentunit",
         limiares=passos((None, VERDE), (0.01, AMARELO), (0.05, VERMELHO)), descricao="Fração de respostas 5xx nos últimos 2 min. Amarelo > 1%, vermelho > 5%.")
d.numero("Latência p99 (pior serviço)", f'max(histogram_quantile(0.99, sum by (le, servico) (rate(cinebridge_http_duracao_segundos_bucket[2m]))))', 8, 1, 4, 4, unidade="s",
         limiares=passos((None, VERDE), (1, AMARELO), (2, VERMELHO)), descricao="Amarelo > 1 s, vermelho > 2 s (mesmo limite que aciona a troca de estratégia).")
d.numero("CPU do container mais carregado", f'max(sum by ({SVC_CPU}) (rate(container_cpu_usage_seconds_total{{{COMPOSE}}}[1m]))) * 100', 12, 1, 4, 4, unidade="percent",
         limiares=passos((None, VERDE), (50, AMARELO), (70, VERMELHO)), descricao="% de um núcleo. Acima de 70% por 10 min a governança sobe uma réplica.", decimais=0)
d.numero("Mensagens na fila (RabbitMQ)", 'sum(rabbitmq_queue_messages_ready)', 16, 1, 4, 4, limiares=passos((None, VERDE), (50, AMARELO), (100, VERMELHO)), descricao="Mensagens prontas aguardando consumo. Amarelo > 50, vermelho > 100.", decimais=0)
d.numero("Mensagens sem ack", 'sum(rabbitmq_queue_messages_unacked)', 20, 1, 4, 4, limiares=passos((None, VERDE), (50, AMARELO), (200, VERMELHO)), decimais=0)

d.linha("Latência por serviço (percentis)", 5)
for i, (q, nome) in enumerate([(0.50, "p50"), (0.90, "p90"), (0.99, "p99")]):
    d.serie(f"Latência {nome}", [(f'histogram_quantile({q}, sum by (le, servico) (rate(cinebridge_http_duracao_segundos_bucket{{{SVC}}}[$__rate_interval])))', "{{servico}}")],
            i * 8, 6, 8, 8, unidade="s", minimo=0, limiares=passos((None, VERDE), (1, AMARELO), (2, VERMELHO)),
            descricao=f"Percentil {nome} do tempo de resposta HTTP. A linha vermelha em 2 s é o limite da regra de troca de estratégia.")

d.linha("Erros e tráfego", 14)
d.serie("Taxa de erros por serviço", [(f'sum by (servico) (rate(cinebridge_http_erros_total{{{SVC}}}[$__rate_interval])) / clamp_min(sum by (servico) (rate(cinebridge_http_requisicoes_total{{{SVC}}}[$__rate_interval])), 1e-9)', "{{servico}}")],
        0, 15, 8, 8, unidade="percentunit", minimo=0, limiares=passos((None, VERDE), (0.05, AMARELO), (0.1, VERMELHO)), descricao="4xx + 5xx sobre o total de requisições. Inclui erros do cliente (validação).")
d.serie("Requisições por segundo", [(f'sum by (servico) (rate(cinebridge_http_requisicoes_total{{{SVC}}}[$__rate_interval]))', "{{servico}}")], 8, 15, 8, 8, unidade="reqps", minimo=0, empilhar=True)
d.serie("Mensagens RabbitMQ processadas/s", [(f'sum by (servico, fila, resultado) (rate(cinebridge_mensagens_total[$__rate_interval]))', "{{servico}} · {{fila}} · {{resultado}}")], 16, 15, 8, 8, unidade="ops", minimo=0)

d.linha("Recursos dos containers", 23)
d.serie("CPU por container", [(f'sum by ({SVC_CPU}) (rate(container_cpu_usage_seconds_total{{{COMPOSE}}}[$__rate_interval])) * 100', "{{container_label_com_docker_compose_service}}")],
        0, 24, 8, 8, unidade="percent", minimo=0, limiares=passos((None, VERDE), (70, VERMELHO)), descricao="Média de todas as réplicas do serviço, em % de um núcleo. Linha vermelha = limite de escalonamento (70%).")
d.serie("Memória por container", [(f'sum by ({SVC_CPU}) (container_memory_working_set_bytes{{{COMPOSE}}})', "{{container_label_com_docker_compose_service}}")], 8, 24, 8, 8, unidade="bytes", minimo=0)
d.serie("Heap do Node.js", [('sum by (servico) (nodejs_heap_size_used_bytes)', "{{servico}}")], 16, 24, 8, 8, unidade="bytes", minimo=0, descricao="Memória heap usada por serviço (prom-client).")

d.linha("Filas do RabbitMQ", 32)
d.serie("Mensagens prontas por fila", [('sum by (queue) (rabbitmq_detailed_queue_messages_ready)', "{{queue}}")], 0, 33, 12, 8, minimo=0, limiares=passos((None, VERDE), (100, VERMELHO)), descricao="Backlog de cada fila (dead-letter queues acumulam mensagens rejeitadas).")
d.serie("Mensagens sem ack por fila", [('sum by (queue) (rabbitmq_detailed_queue_messages_unacked)', "{{queue}}")], 12, 33, 12, 8, minimo=0)

d.linha("Erros nos logs (Loki)", 41)
d.logs("Logs de nível error dos microsserviços", '{servico=~"cinebridge-.*"} | json | nivel="error"', 0, 42, 24, 9)
d.salvar("saude-operacional.json", "cinebridge-saude", "Latência p50/p90/p99, erros, CPU/memória e filas do RabbitMQ, com limiares visuais.", ["operacao"])

# ------------------------------------------------------------------------------------------------ 2. Inteligência de Negócio
n = Painel("Inteligência de Negócio")
n.linha("Indicadores do período selecionado", 0)
n.numero("Recomendações no período", 'sum(increase(cinebridge_recomendacoes_geradas_total[$__range]))', 0, 1, 4, 4, decimais=0, limiares=passos((None, "blue")))
n.numero("Recomendações por hora", 'sum(increase(cinebridge_recomendacoes_geradas_total[$__range])) / ($__range_s / 3600)', 4, 1, 4, 4, decimais=1, limiares=passos((None, "blue")), descricao="Média por hora no período selecionado.")
n.numero("Taxa de aceitação de convites", 'sum(increase(cinebridge_convites_total{resultado="aceito"}[$__range])) / clamp_min(sum(increase(cinebridge_convites_total[$__range])), 1e-9)', 8, 1, 4, 4,
         unidade="percentunit", limiares=passos((None, VERMELHO), (0.4, AMARELO), (0.7, VERDE)), descricao="Convites aceitos ÷ convites respondidos.")
n.numero("Tempo médio de formação de equipe", 'sum(increase(cinebridge_equipe_formacao_segundos_sum[$__range])) / clamp_min(sum(increase(cinebridge_equipe_formacao_segundos_count[$__range])), 1e-9)', 12, 1, 4, 4,
         unidade="s", limiares=passos((None, VERDE), (300, AMARELO), (900, VERMELHO)), descricao="Da primeira recomendação do projeto até todos os convites aceitos.")
n.numero("Equipes confirmadas", 'sum(increase(cinebridge_equipes_confirmadas_total[$__range]))', 16, 1, 4, 4, decimais=0, limiares=passos((None, VERDE)))
n.numero("Receita potencial", 'max(cinebridge_receita_potencial_reais)', 20, 1, 4, 4, unidade="currencyBRL", limiares=passos((None, VERDE)),
         descricao="Comissão da plataforma (COMISSAO_PLATAFORMA, padrão 5%) sobre o orçamento dos projetos em andamento.", decimais=0)

n.linha("Demanda e conversão", 5)
n.serie("Recomendações por hora (janela móvel de 1 h)", [('sum(increase(cinebridge_recomendacoes_geradas_total[1h]))', "recomendações/h")], 0, 6, 8, 8, minimo=0, descricao="Quantas recomendações foram geradas na última hora, a cada instante.")
n.serie("Convites aceitos × recusados", [('sum(increase(cinebridge_convites_total{resultado="aceito"}[$__rate_interval]))', "aceitos"), ('sum(increase(cinebridge_convites_total{resultado="recusado"}[$__rate_interval]))', "recusados")], 8, 6, 8, 8, minimo=0, empilhar=True)
n.serie("Tempo de formação de equipe (média móvel)", [('sum(rate(cinebridge_equipe_formacao_segundos_sum[10m])) / clamp_min(sum(rate(cinebridge_equipe_formacao_segundos_count[10m])), 1e-9)', "segundos")], 16, 6, 8, 8, unidade="s", minimo=0)

n.linha("Projetos e receita", 14)
n.pizza("Distribuição de projetos ativos por gênero", 'max by (genero) (cinebridge_projetos_ativos)', "{{genero}}", 0, 15, 8, 8)
n.serie("Receita potencial ao longo do tempo", [('max(cinebridge_receita_potencial_reais)', "receita potencial"), ('max(cinebridge_orcamento_projetos_ativos_reais)', "orçamento dos projetos ativos")], 8, 15, 8, 8, unidade="currencyBRL", minimo=0)
n.serie("Projetos por status", [('max by (status) (cinebridge_projetos_por_status)', "{{status}}")], 16, 15, 8, 8, minimo=0, empilhar=True)

n.linha("Profissionais e notificações", 23)
n.numero("Profissionais cadastrados", 'max(cinebridge_profissionais_total)', 0, 24, 4, 8, decimais=0, limiares=passos((None, "blue")))
n.barras("Profissionais por especialidade", 'max by (especialidade) (cinebridge_profissionais_por_especialidade)', "{{especialidade}}", 4, 24, 10, 8)
n.barras("Taxa de entrega por canal", 'sum by (canal) (increase(cinebridge_notificacoes_entregues_total[$__range])) / clamp_min(sum by (canal) (increase(cinebridge_notificacoes_entregues_total[$__range]) + increase(cinebridge_notificacoes_falhas_total[$__range])), 1e-9)', "{{canal}}", 14, 24, 10, 8, unidade="percentunit")

n.linha("Qualidade das recomendações", 32)
n.serie("Nota média da equipe recomendada, por algoritmo", [('sum by (algoritmo) (rate(cinebridge_recomendacao_pontuacao_sum[5m])) / clamp_min(sum by (algoritmo) (rate(cinebridge_recomendacao_pontuacao_count[5m])), 1e-9)', "{{algoritmo}}")], 0, 33, 12, 8, minimo=0, descricao="Média das avaliações (1 a 5) dos profissionais escolhidos.")
n.serie("Cobertura dos papéis pedidos, por algoritmo", [('sum by (algoritmo) (rate(cinebridge_recomendacao_cobertura_ratio_sum[5m])) / clamp_min(sum by (algoritmo) (rate(cinebridge_recomendacao_cobertura_ratio_count[5m])), 1e-9)', "{{algoritmo}}")], 12, 33, 12, 8, unidade="percentunit", minimo=0)
n.salvar("inteligencia-de-negocio.json", "cinebridge-negocio", "Recomendações por hora, aceitação de convites, formação de equipes, projetos por gênero e receita potencial.", ["negocio"], janela="now-6h")

# ------------------------------------------------------------------------------------------------ 3. Evolução Dinâmica
e = Painel("Evolução Dinâmica")
anot = [
    {"datasource": PROM, "enable": True, "iconColor": "orange", "name": "Ações da governança", "expr": 'sum by (regra, acao) (increase(cinebridge_governanca_acoes_total[1m])) > 0',
     "titleFormat": "Governança: {{acao}}", "textFormat": "regra {{regra}}", "step": "15s", "useValueForTime": False},
    {"datasource": LOKI, "enable": True, "iconColor": "purple", "name": "Auditoria (motivo)", "expr": '{servico="cinebridge-governanca"} |= "auditoria_governanca" | json', "titleFormat": "{{acao}}", "textFormat": "{{motivo}}"},
]
e.linha("O que a governança decidiu (as linhas verticais dos gráficos marcam cada decisão)", 0)
e.estados("Estratégia imposta pela governança", 'max by (estrategia) (cinebridge_config_estrategia_forcada{estrategia!="nenhuma"})', "{{estrategia}}", 0, 1, 12, 5)
e.numero("Ações da governança no período", 'sum(increase(cinebridge_governanca_acoes_total[$__range]))', 12, 1, 4, 5, decimais=0, limiares=passos((None, "blue")))
e.numero("Réplicas extras ativas", 'sum(cinebridge_governanca_replicas) or vector(0)', 16, 1, 4, 5, decimais=0, limiares=passos((None, VERDE), (1, AMARELO)))
e.numero("Pedidos com estratégia trocada", 'sum(increase(cinebridge_estrategia_substituicoes_total[$__range])) or vector(0)', 20, 1, 4, 5, decimais=0, limiares=passos((None, "blue")))

e.linha("Troca de estratégia: efeito na latência e na qualidade", 6)
e.serie("Latência média por algoritmo", [('sum by (algoritmo) (rate(cinebridge_recomendacao_duracao_segundos_sum[2m])) / clamp_min(sum by (algoritmo) (rate(cinebridge_recomendacao_duracao_segundos_count[2m])), 1e-9)', "{{algoritmo}}")],
        0, 7, 8, 8, unidade="s", minimo=0, limiares=passos((None, VERDE), (2, VERMELHO)), descricao="Quando o principal passa de 2 s por 5 min, a governança troca para regrasdeorcamento e a latência cai.")
e.serie("Nota média da equipe (precisão) por algoritmo", [('sum by (algoritmo) (rate(cinebridge_recomendacao_pontuacao_sum[5m])) / clamp_min(sum by (algoritmo) (rate(cinebridge_recomendacao_pontuacao_count[5m])), 1e-9)', "{{algoritmo}}")],
        8, 7, 8, 8, minimo=0, descricao="Mostra o que se perde em qualidade ao trocar para o algoritmo mais rápido.")
e.serie("Tempo do algoritmo em si (sem rede)", [('sum by (algoritmo) (rate(cinebridge_algoritmo_execucao_segundos_sum[2m])) / clamp_min(sum by (algoritmo) (rate(cinebridge_algoritmo_execucao_segundos_count[2m])), 1e-9)', "{{algoritmo}}")],
        16, 7, 8, 8, unidade="s", minimo=0)

e.linha("Cache: efeito na latência", 15)
e.serie("Taxa de acerto do cache", [('sum(rate(cinebridge_cache_acertos_total[2m])) / clamp_min(sum(rate(cinebridge_cache_acertos_total[2m])) + sum(rate(cinebridge_cache_erros_total[2m])), 1e-9)', "taxa de acerto")],
        0, 16, 8, 8, unidade="percentunit", minimo=0, limiares=passos((None, VERMELHO), (0.3, VERDE), (0.8, AMARELO)), descricao="< 30%: a governança aumenta expiração e tamanho. > 80%: reduz a expiração.")
e.serie("Configuração do cache em vigor", [('max(cinebridge_config_cache_ttl_ms) / 1000', "expiração (s)"), ('max(cinebridge_config_cache_max_entradas)', "tamanho máximo (entradas)")], 8, 16, 8, 8, minimo=0)
e.serie("Latência do POST / (p50 e p90) × acerto do cache", [
    ('histogram_quantile(0.5, sum by (le) (rate(cinebridge_http_duracao_segundos_bucket{servico="cinebridge-api",rota="/"}[2m])))', "p50 (s)"),
    ('histogram_quantile(0.9, sum by (le) (rate(cinebridge_http_duracao_segundos_bucket{servico="cinebridge-api",rota="/"}[2m])))', "p90 (s)")],
    16, 16, 8, 8, unidade="s", minimo=0, descricao="Compare com a taxa de acerto ao lado: quando o cache esquenta, a latência média cai.")

e.linha("Escalonamento", 24)
e.serie("CPU média por serviço (como a governança enxerga)", [('max by (servico) (cinebridge_governanca_cpu_percentual)', "{{servico}}")], 0, 25, 8, 8, unidade="percent", minimo=0, limiares=passos((None, VERDE), (70, VERMELHO)))
e.serie("Instâncias por serviço", [(f'count by (servico) (up{{{SVC}}} == 1)', "{{servico}}")], 8, 25, 8, 8, minimo=0, descricao="Sobe quando a governança cria uma réplica e volta quando ela é removida.")
e.serie("Latência p90 por serviço", [(f'histogram_quantile(0.9, sum by (le, servico) (rate(cinebridge_http_duracao_segundos_bucket{{{SVC}}}[2m])))', "{{servico}}")], 16, 25, 8, 8, unidade="s", minimo=0)

e.linha("Trilha de auditoria", 33)
e.tabela("Ações da governança (acumulado)", 'sum by (regra, acao) (cinebridge_governanca_acoes_total)', 0, 34, 8, 9)
e.logs("Decisões registradas (log de auditoria)", '{servico="cinebridge-governanca"} |= "auditoria_governanca"', 8, 34, 16, 9)
e.salvar("evolucao-dinamica.json", "cinebridge-evolucao", "Correlaciona as mudanças automáticas de configuração com o desempenho e a qualidade das recomendações.", ["governanca"], anotacoes=anot, janela="now-1h")
print("dashboards gerados em", SAIDA)
