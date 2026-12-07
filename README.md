# cinebridge: tutorial completo (Atividade 5)

## 1. Visão geral

Este tutorial documenta a **Atividade 5**. O sistema da Atividade 4 (quatro microsserviços independentes, cada um com seu PostgreSQL, conversando por filas RabbitMQ e executados com Docker Compose) ganhou duas coisas:

1. **Observabilidade completa:** métricas (Prometheus), logs estruturados (Loki) e rastreamento distribuído (Jaeger), vistos em **três dashboards do Grafana** e com **cinco regras de alerta**.
2. **Um quinto serviço, o `cinebridge-governanca`**, que lê essas métricas e **altera o comportamento do sistema em tempo de execução, sem reiniciar nada**: troca a estratégia de recomendação, ajusta o cache, sobe e remove réplicas de container e controla a retenção de logs e a amostragem de traces. Cada decisão fica numa trilha de auditoria.

O recomendador de equipes e seus padrões de projeto (Strategy, Template Method, Observer, Visitor, Prototype, Factory Method, Abstract Factory, Adapter, Composite e Decorator, das Atividades 1 a 3) e a arquitetura de microsserviços da Atividade 4 **continuam como estavam**. Os padrões estão no `cinebridge-api` e são descritos, só como referência, no **Apêndice A**. Tudo o que for novo nesta atividade vem marcado com **(Atividade 5)** quando o contexto pedir.

> **Atenção aos caminhos:** os padrões das Atividades 1 a 3 estão em `AV5/cinebridge-api/src/...`. O serviço novo está em `AV5/cinebridge-governanca/` e a configuração da pilha de observabilidade (Prometheus, Grafana, Loki, Alloy) está em `AV5/observabilidade/`.

### 1.1 O que é novo e o que não mudou

| Aspecto | Antes (Atividade 4) | Agora (Atividade 5) |
|---|---|---|
| Containers | 9 (4 serviços, 4 bancos, RabbitMQ) | **17**: os 9 anteriores + `cinebridge-governanca`, Prometheus, cAdvisor, Loki, Alloy, Jaeger, Grafana e o `loki-init` (que roda uma vez e sai) |
| Métricas | só `GET /health` | `GET /metrics` **em todos os serviços** (HTTP, heap do Node, mensagens do RabbitMQ e métricas de negócio), mais o RabbitMQ (plugin `rabbitmq_prometheus`) e CPU/memória de cada container (cAdvisor). O Prometheus coleta a cada 15 s |
| Logs | linhas JSON simples no console | JSON estruturado (pino) com `timestamp`, `nivel`, `servico` e `correlationId`/`traceId`; o **Grafana Alloy** envia o stdout de todos os containers ao **Loki** |
| Rastreamento | nenhum | **OpenTelemetry → Jaeger**: um mesmo trace atravessa API → RabbitMQ → profissionais/projetos (o `traceparent` viaja nos cabeçalhos das mensagens) |
| Dashboards | nenhum | **Grafana** com 3 dashboards provisionados: *Saúde Operacional*, *Inteligência de Negócio* e *Evolução Dinâmica* |
| Alertas | nenhum | 5 regras no Prometheus (serviço fora do ar, latência p99, erros 5xx, fila acumulando, CPU alta) |
| Configuração | fixa, lida do `.env` na partida | **dinâmica**: o exchange `cinebridge.configuracao` (fanout) entrega ordens de estratégia, cache e amostragem de traces às instâncias em execução |
| Cache de recomendações | só quando o pedido trazia `"decoradores": ["cache"]` | **ligado por padrão** (`CACHE_RECOMENDACAO_PADRAO=true`), com TTL e tamanho ajustáveis em tempo de execução |
| Autonomia | nenhuma | **4 regras** da governança (estratégia, cache, escalonamento horizontal, retenção) |
| Auditoria | log dos observadores | + trilha de auditoria da governança (`GET /auditoria`, log no Loki, métrica e arquivo `.jsonl`) |
| Testes | 209 (176 + 11 + 15 + 7) | **343** (207 API + 29 profissionais + 33 projetos + 24 notificações + 50 governança), mais o `node scripts/e2e.mjs`, que agora confere também a observabilidade e a governança |
| Ferramentas | `scripts/e2e.mjs` | + `scripts/carga.mjs` (gera tráfego para encher os dashboards) |

**O que a Atividade 5 não mudou:** os padrões de projeto e os algoritmos das Atividades 1 a 3, o seed dos bancos e as rotas `POST /`, `POST /equipe/substituir` e `POST /convites/responder` (mesmos corpos, mesmos resultados esperados). Entrou apenas a rota `GET /metrics` em cada serviço e o `GET /auditoria` e o `GET /estado` na governança.

Há **duas mudanças de comportamento** que valem ser conhecidas (detalhes na seção 6.2): o cache de recomendações agora vem ligado por padrão (isso não altera o resultado, só acelera pedidos repetidos) e a governança pode **impor uma estratégia** a todos os pedidos quando o recomendador principal fica lento.

### 1.2 Por que a Atividade 5 era necessária

Depois da Atividade 4 o sistema estava dividido em partes independentes, mas ninguém enxergava o que acontecia dentro delas e nenhuma parte reagia sozinha a problemas. Sem métricas, logs e traces ligados entre si, descobrir **onde** um pedido ficou lento significa abrir o log de cada container. Sem automação, alguém precisa notar a lentidão, trocar a estratégia, aumentar o cache ou subir uma réplica **à mão**. A Atividade 5 acrescenta os dois lados: a **observabilidade** responde "o que está acontecendo?" e a **governança** responde "o que fazer a respeito?" de forma automática e auditável.

### 1.3 Por onde começar

| Quero...                                                                                  | Vá para      |
| ----------------------------------------------------------------------------------------- | ------------ |
| Subir tudo e abrir o Grafana                                                              | seção 3      |
| Entender a arquitetura e os novos containers                                              | seção 5      |
| Usar a API de recomendação (exemplos prontos)                                             | seção 6      |
| Entender métricas, logs, traces, dashboards e alertas                                     | **seção 11** |
| Entender as regras autônomas e a trilha de auditoria                                      | **seção 12** |
| Roteiros para ver tudo funcionando (carga, trace, troca de estratégia, réplicas, alertas) | **seção 13** |
| Rodar os testes                                                                           | seção 9      |
| Ver o que ficou de fora                                                                   | seção 14     |

### 1.4 Histórico: o que a Atividade 4 trouxe em relação às Atividades 1 a 3

| Aspecto | Antes (Atividades 1 a 3) | Atividade 4 |
|---|---|---|
| Aplicações | uma só, num único processo | **quatro independentes**, cada uma com pasta, `package.json`, Dockerfile, `.env` e testes próprios |
| Banco de dados | um PostgreSQL para tudo | **quatro** PostgreSQL, um por serviço (sem chave estrangeira entre eles) |
| Profissionais | lidos do banco local (`ProfissionalProviderTypeorm`) | pedidos ao `cinebridge-profissionais` **pela fila** `consulta-profissionais` (`ProfissionalProviderMQ`) |
| Projetos | só um objeto em memória durante a recomendação | serviço próprio, `cinebridge-projetos` (REST + fila `consulta-projetos`), que guarda o projeto e publica eventos do ciclo de vida |
| Eventos | barramento em memória (`BarramentoEmMemoria`) | **RabbitMQ**: `eventos-recomendacao` e `eventos-projetos` |
| Notificações | observadores que apenas escreviam no log | `cinebridge-notificacoes` consome os eventos e **grava** e-mail e mensagem interna |
| Execução | `npm install`, `.env`, `migration:run`, `npm start` | `docker compose up -d --build` (migrations e seed rodam sozinhas) |
| Saúde | `GET /saude` | `GET /health` em todos os serviços, checando banco **e** RabbitMQ |
| Testes | 158 | 176 (API) + 11 + 15 + 7 |

Até a Atividade 3 tudo rodava num único processo, com um único banco, o que impedia escalar, atualizar ou derrubar uma parte sem afetar as outras. A Atividade 4 separou o sistema por **domínio funcional**, containerizou cada parte e trocou as chamadas diretas por **mensagens assíncronas**.

---

## 2. Pré-requisitos

| Item | Versão | Observação |
|---|---|---|
| Docker Desktop (Windows) ou Docker Engine + plugin Compose (Linux) | recente | **único requisito para rodar o sistema**: Node.js, PostgreSQL e RabbitMQ rodam dentro dos containers |
| Node.js | 18 ou superior | só para rodar os testes, o teste de ponta a ponta (`scripts/e2e.mjs`) e o gerador de carga (`scripts/carga.mjs`) **fora** dos containers (`node -v`) |
| Portas livres no computador | 3000 a 3005, 5432 a 5435, 5672, 8081, 9090, 3100, 15672 e 16686 | **(Atividade 5)** a pilha de observabilidade publica Grafana (3005), Prometheus (9090), Jaeger (16686), Loki (3100) e cAdvisor (8081), além das portas da Atividade 4 |

**(Atividade 5) Acesso ao Docker:** a `cinebridge-governanca`, o Alloy e o cAdvisor usam o que o `docker-compose.yml` monta para eles (o socket `/var/run/docker.sock`, `/sys` e `/var/lib/docker`); a governança usa o socket para subir e remover réplicas (seção 12.6). São 17 containers, então feche programas pesados se o computador ficar lento.

**Compatibilidade exigida pela atividade:** Windows 10 ou superior, Ubuntu 24.04.03 ou superior e derivados do Ubuntu. Os Dockerfiles e o `docker-compose.yml` não dependem de scripts de shell (nada de bash ou caminhos com `/` fixos no host), e o `.gitattributes` normaliza as quebras de linha dos arquivos que vão para dentro dos containers. O `AdaptadorLocal` (armazenamento em disco) monta caminhos com `path` e `os`, nunca com separadores fixos, e bloqueia caminhos com `..`.

---

## 3. Instalação e execução

Os mesmos comandos funcionam no **Ubuntu/derivados** (terminal) e no **Windows 10+** (PowerShell ou Git Bash). Na pasta `AV5` (a que contém o `docker-compose.yml`):

```bash
docker --version && docker compose version     # confere a instalação
docker compose up -d --build                   # compila as 5 imagens e sobe os 17 containers
docker compose ps                              # espere os containers aparecerem como "healthy"
curl http://localhost:3000/health              # {"status":"ok","servico":"cinebridge-api","dependencias":{"banco":"up","rabbitmq":"up"}}
```

> Se a sua instalação for antiga e só tiver o comando com hífen, use `docker-compose` no lugar de `docker compose`. No PowerShell, use `curl.exe` em vez de `curl`.

**O que esperar no `docker compose ps` (Atividade 5):** são mais containers e mais imagens para baixar do que na Atividade 4, então a primeira subida demora mais. Têm health check o RabbitMQ, os 4 bancos, os 5 serviços (4 de negócio + governança), o Prometheus, o Loki e o Grafana; o cAdvisor, o Alloy e o Jaeger não têm. O `loki-init` aparece como `Exited (0)`: é normal, ele só cria uma vez o arquivo de configuração dinâmica do Loki e termina.

Nada de `npm install`, `.env` manual ou `migration:run`: cada serviço lê o próprio `.env` (já na sua pasta) e **cria as tabelas sozinho na partida** (migrations versionadas). Na primeira execução o serviço de profissionais popula o banco com 32 profissionais e 160 avaliações, e o de projetos com 10 projetos (alternando os 4 tipos). Se o banco já tiver dados, o seed é ignorado. Os dashboards, as fontes de dados do Grafana e as regras de alerta do Prometheus também são **provisionados sozinhos** a partir de `observabilidade/`.

| Endereço | O que é |
|---|---|
| `http://localhost:3000` | **API de recomendação** (`cinebridge-api`), o único ponto de entrada para o cliente |
| `http://localhost:3001` | `cinebridge-profissionais` (cadastro e consulta) |
| `http://localhost:3002` | `cinebridge-projetos` (ciclo de vida dos projetos) |
| `http://localhost:3003` | `cinebridge-notificacoes` (consulta das notificações geradas) |
| `http://localhost:3004` | **(Atividade 5)** `cinebridge-governanca` (`GET /auditoria`, `GET /estado`, `GET /health`) |
| `http://localhost:3005` | **(Atividade 5)** **Grafana** (usuário `admin`, senha `cinebridge`): os 3 dashboards |
| `http://localhost:9090` | **(Atividade 5)** Prometheus (`/targets`, `/alerts`, consultas PromQL) |
| `http://localhost:16686` | **(Atividade 5)** Jaeger (rastreamento distribuído) |
| `http://localhost:3100` | **(Atividade 5)** Loki (a consulta de logs é feita pelo Grafana; esta porta é a API) |
| `http://localhost:8081` | **(Atividade 5)** cAdvisor (CPU e memória por container) |
| `http://localhost:15672` | painel do RabbitMQ (usuário e senha `guest`): filas, taxas de entrega e erros |

Todos os serviços respondem `GET /metrics` na própria porta (formato Prometheus).

**Para ver os dashboards com dados** (na pasta `AV5`, com o sistema no ar e só precisando de Node 18+):

```bash
node scripts/carga.mjs 120 5      # 120 s de tráfego, 5 pedidos por segundo (os parâmetros são opcionais)
```

Depois abra o Grafana em `http://localhost:3005`. O dashboard inicial é o *Saúde Operacional*. A seção 13 traz os roteiros completos.

Comandos do dia a dia:

```bash
docker compose logs -f                      # logs de todos (ou: docker compose logs -f cinebridge-api)
docker compose down                         # encerra e mantém os dados nos volumes
docker compose down -v                      # encerra e APAGA os dados (o próximo up recomeça do seed)
NODE_VERSION=22 docker compose up -d --build   # usa outra versão do Node nas imagens (padrão: 18)
```

**Rodar um serviço fora do Docker (desenvolvimento):** deixe a infraestrutura no Compose e rode o serviço no terminal, dentro da pasta dele. As variáveis têm padrões para `localhost`, então não é preciso configurar nada. Fora do Docker o endereço padrão do Jaeger (`http://jaeger:4318`) não existe, então desligue o envio de traces com `OTEL_TRACES_ENABLED=false` (as métricas em `/metrics` continuam funcionando).

```bash
docker compose up -d cinebridge-mq profissionais-db projetos-db recomendacoes-db notificacoes-db
cd cinebridge-profissionais && npm ci && OTEL_TRACES_ENABLED=false npm start      # idem nos demais (cinebridge-api, -projetos, -notificacoes)
```

No PowerShell, defina a variável antes: `$env:OTEL_TRACES_ENABLED="false"; npm start`.

> **Dados e versões antigas:** os bancos ficam em volumes do Docker e **não reaproveitam** o banco único das Atividades 1 a 3 (são quatro bancos, um por serviço). O histórico do Prometheus, do Grafana, do Loki e do Jaeger também fica em volumes (`prometheus-data`, `grafana-data`, `loki-data`, `jaeger-data`), então sobrevive a `docker compose down`; só `down -v` apaga. Não existe mais `npm run migration:run` na raiz nem `.envExemplo`: as variáveis ficam em `cinebridge-<serviço>/.env` e `env/*.env` (valores de desenvolvimento; troque as senhas, inclusive a do Grafana, antes de uma implantação real).

---

## 4. Mapa do projeto

O projeto é uma pasta (`AV5/`) com **cinco aplicações independentes**. Cada uma tem seu `package.json`, seu `Dockerfile`, seu `.env` e seus testes; os quatro serviços de negócio têm **seu próprio banco**; nenhuma importa código da outra.

```
AV5/
├── docker-compose.yml          orquestra os 17 containers (5 serviços, 4 bancos, RabbitMQ e a pilha de observabilidade)
├── env/                        variáveis dos bancos PostgreSQL, do RabbitMQ e do Grafana
├── exemplos/*.json             requisições de exemplo (projeto, documentário, animação, publicitário)
├── scripts/
│   ├── e2e.mjs                 teste de ponta a ponta (só precisa de Node): serviços, filas, bancos, observabilidade e governança
│   └── carga.mjs               (Atividade 5) gera tráfego realista para encher os dashboards
├── observabilidade/            (Atividade 5) configuração da pilha de observabilidade
│   ├── prometheus/             prometheus.yml (alvos e coleta) e alertas.yml (5 regras de alerta)
│   ├── grafana/                provisioning/ (fontes de dados e pasta de dashboards), dashboards/*.json e gerar_dashboards.py
│   ├── loki/loki.yml           Loki em modo single-binary, com retenção por compactação
│   ├── alloy/config.alloy      coletor de logs: lê o stdout dos containers pelo socket do Docker e envia ao Loki
│   └── rabbitmq/enabled_plugins  habilita o plugin rabbitmq_prometheus
├── cinebridge-api/             recomendação e orquestração: todo o domínio das Atividades 1 a 3 (REST :3000)
├── cinebridge-profissionais/   cadastro e consulta de profissionais (REST :3001 + fila consulta-profissionais)
├── cinebridge-projetos/        ciclo de vida dos projetos (REST :3002 + fila consulta-projetos + eventos-projetos)
├── cinebridge-notificacoes/    envio de notificações (REST :3003; consome eventos-projetos e eventos-recomendacao)
└── cinebridge-governanca/      (Atividade 5) regras autônomas: lê o Prometheus e muda o sistema em execução (REST :3004)
```

Dentro de `cinebridge-api/src/`:

```
src/
├── main.ts                   # liga tudo: banco, RabbitMQ, configuração remota, observadores, service e servidor
├── server.ts                 # Fastify (recebe service e registro por injeção) + GET /health, GET /metrics e GET /recomendacoes
├── logger.ts                 # NOVO (Atividade 5): log JSON estruturado (pino) com correlationId = traceId
├── controller/               # schemas de validação e handlers HTTP (agora medem duração/qualidade e consultam a configuração dinâmica)
├── servico/                  # ServiceRecomendacao: cache, retry, fallback + registro do projeto e histórico
├── SistemaRecomendacao/      # fachada: recomendar, substituir, convites + adaptadores
├── Equipe/ e Projetos/       # modelos de domínio (Projeto tem servicoPrincipal)
├── Strategy/                 # 3 estratégias + StrategyFactory (aceita decoradores; cache padrão da Atividade 5)
├── Observer/                 # e-mail, interno, auditoria, publicador de eventos + ObservadorMetricas (NOVO, Atividade 5)
├── Visitor/                  # validador, compatibilidade, relatório
├── Fabricas/                 # FabricaProjeto, 4 fábricas, RegistroFabricas
│   ├── Validadores/ Recomendadores/ Notificadores/
├── adapter/                  # armazenamento/, pagamento/, profissional/ (+ simuladores/)
├── composite/                # ServicoProjeto, ServicoAtomico, PacoteServico
├── decorator/                # RecomendadorBase, Cache/Auditoria/Compressao + Montador (o Cache lê a configuração dinâmica)
├── configuracao/             # NOVO (Atividade 5): ConfiguracaoDinamica (estratégia imposta, TTL e tamanho do cache, liga/desliga)
├── observabilidade/          # NOVO (Atividade 5): métricas HTTP e de domínio, tracing, propagação pelo RabbitMQ, configuração remota
├── integracao/               # (Atividade 4): ProfissionalProviderMQ, RegistroProjetoMQ, BarramentoRabbitMQ
├── mensageria/               # (Atividade 4): conexão RabbitMQ, publicador com confirmação, cliente RPC, filas, DTOs
├── persistencia/             # (Atividade 4): entidades, migration e histórico em recomendacoes-db
├── infra/                    # (Atividade 4): config (env), conexão com o banco, /health, encerramento limpo
└── __tests__/                # 207 testes (domínio, integração com o RabbitMQ, governança dinâmica e observabilidade)
```

As outras três aplicações de negócio são pequenas e têm só o que usam: `main.ts`, `infra/`, `mensageria/` (apenas o papel que cada uma tem nas filas), `persistencia/` (entidades, migration e seed do banco dela), as regras do serviço e o REST. Na Atividade 5 cada uma ganhou também `logger.ts`, `observabilidade/` (métricas HTTP, tracing e configuração remota) e `metricasDominio.ts` (as métricas de negócio do serviço).

Dentro de `cinebridge-governanca/src/` (Atividade 5):

```
src/
├── main.ts                   # liga: RabbitMQ, Prometheus, Docker, auditoria, as 4 regras e o motor
├── motor.ts                  # avalia as regras a cada INTERVALO_MS; uma regra que falha não derruba as outras
├── regras/                   # Regra (interface + Persistencia) e as 4 regras: RegraEstrategia, RegraCache, RegraEscalonamento, RegraRetencao
├── prometheus.ts             # cliente das consultas PromQL
├── docker.ts                 # cliente mínimo da Docker Engine API pelo socket (subir/remover réplicas, medir volumes)
├── publicador.ts             # publica as ordens no exchange fanout cinebridge.configuracao
├── auditoria.ts              # trilha de auditoria (memória, log JSON, métrica e arquivo .jsonl)
├── servidor.ts               # Fastify: GET /auditoria, GET /estado, GET /health e GET /metrics
├── observabilidade/ infra/ mensageria/ logger.ts    # o mesmo padrão dos outros serviços
└── __tests__/                # 50 testes (regras com relógio e dublês, publicador, observabilidade, infraestrutura)
```

---

## 5. Arquitetura de microsserviços (Atividade 4, ampliada na Atividade 5)

### 5.1 Os containers

O diagrama abaixo é o da Atividade 4 (serviços, filas e bancos). O `cinebridge-governanca` e a pilha de observabilidade, que se ligam a todos esses containers, estão no diagrama da seção 11.1 e na seção 12.1.

```mermaid
flowchart LR
  cliente([cliente HTTP]) -->|REST :3000| api[cinebridge-api]
  api -- "consulta-profissionais (RPC)" --> mq{{cinebridge-mq<br/>RabbitMQ}}
  api -- "consulta-projetos (RPC)" --> mq
  api -- "eventos-recomendacao" --> mq
  mq --> prof[cinebridge-profissionais :3001]
  mq --> proj[cinebridge-projetos :3002]
  proj -- "eventos-projetos" --> mq
  mq --> notif[cinebridge-notificacoes :3003]
  api --- dbr[(recomendacoes-db :5434)]
  prof --- dbp[(profissionais-db :5432)]
  proj --- dbj[(projetos-db :5433)]
  notif --- dbn[(notificacoes-db :5435)]
```

| Container | Imagem | Porta (host) | Função |
|---|---|---|---|
| `cinebridge-api` | build de `cinebridge-api/Dockerfile` | 3000 | Recomendação e orquestração; único ponto de entrada REST |
| `cinebridge-profissionais` | build de `cinebridge-profissionais/Dockerfile` | 3001 | Cadastro/consulta de profissionais; responde à fila `consulta-profissionais` |
| `cinebridge-projetos` | build de `cinebridge-projetos/Dockerfile` | 3002 | Ciclo de vida dos projetos; responde `consulta-projetos`; publica `eventos-projetos` |
| `cinebridge-notificacoes` | build de `cinebridge-notificacoes/Dockerfile` | 3003 | Consome `eventos-projetos` e `eventos-recomendacao`; grava e "envia" notificações |
| `cinebridge-mq` | `rabbitmq:3-management-alpine` | 5672, 15672 | Barramento de mensagens |
| `profissionais-db`, `projetos-db`, `recomendacoes-db`, `notificacoes-db` | `postgres:15-alpine` | 5432, 5433, 5434, 5435 | Um banco por serviço, cada um com seu volume |
| `cinebridge-governanca` | build de `cinebridge-governanca/Dockerfile` | 3004 | **(Atividade 5)** Regras autônomas; roda como root para usar o socket do Docker |
| `prometheus` | `prom/prometheus:v2.55.1` | 9090 | **(Atividade 5)** Coleta métricas a cada 15 s (7 dias ou 1 GB) e avalia os alertas |
| `cadvisor` | `gcr.io/cadvisor/cadvisor:v0.49.1` | 8081 | **(Atividade 5)** CPU e memória de cada container |
| `loki-init` | `busybox:1.36` | | **(Atividade 5)** Roda uma vez: cria o arquivo de configuração dinâmica do Loki e sai |
| `loki` | `grafana/loki:3.3.2` | 3100 | **(Atividade 5)** Armazena os logs |
| `alloy` | `grafana/alloy:v1.5.1` | (só interna) | **(Atividade 5)** Coletor: lê o stdout dos containers e envia ao Loki |
| `jaeger` | `jaegertracing/all-in-one:1.62.0` | 16686 | **(Atividade 5)** Traces (armazenamento Badger em disco, expiram em 72 h) |
| `grafana` | `grafana/grafana:11.4.0` | 3005 | **(Atividade 5)** Dashboards, com Prometheus, Loki e Jaeger como fontes |

Todos ficam na rede `cinebridge-net` (bridge) e se enxergam pelo **nome do serviço** (`cinebridge-mq`, `profissionais-db`...). Só a API (3000) escuta em todas as interfaces; as demais portas são publicadas em `127.0.0.1`.

### 5.2 O que cada serviço contém

| Serviço | O que tem (e só ele) |
|---|---|
| `cinebridge-api` | Todo o domínio de recomendação (Apêndice A), cliente RPC, publicador de eventos e o histórico em `recomendacoes-db` |
| `cinebridge-profissionais` | Entidades de profissionais, competências e avaliações, servidor RPC da fila `consulta-profissionais`, REST de cadastro (`GET/POST /profissionais`, `GET /profissionais/:id`) |
| `cinebridge-projetos` | Entidade de projeto, servidor RPC da fila `consulta-projetos`, publicador de `eventos-projetos`, REST do ciclo de vida (`/projetos`, `PUT /projetos/:id`, `POST /projetos/:id/finalizar`) |
| `cinebridge-notificacoes` | Consumidor das duas filas de evento, **Observer** de e-mail e de mensagem interna, REST de consulta (`GET /notificacoes`) |
| `cinebridge-governanca` | **(Atividade 5)** Motor e 4 regras, cliente do Prometheus, cliente da API do Docker, publicador das ordens de configuração, trilha de auditoria e REST de consulta (`GET /auditoria`, `GET /estado`). Não tem banco |

Os serviços **não compartilham código**, só o **contrato das mensagens** (formato JSON das filas): cada um tem a sua cópia dos DTOs e das poucas constantes de que precisa. Como cada banco é independente, **não há chave estrangeira entre eles**: a avaliação do profissional guarda o `projetoId` e uma cópia dos dados do projeto avaliado, e a recomendação guarda só o `projetoId`.

### 5.3 O contrato das filas

| Fila | Padrão | Quem publica → quem consome | Mensagem |
|---|---|---|---|
| `consulta-profissionais` | RPC | api → profissionais | `{ ids?: string[] }` → lista de profissionais |
| `consulta-projetos` | RPC | api → projetos | `{ acao: "registrar" \| "buscar", ... }` |
| `retorno.<uuid>` | resposta | quem responde → chamador | fila exclusiva e temporária, **uma por requisição** |
| `eventos-projetos` | evento | projetos → notificações | `PROJETO_CRIADO`, `PROJETO_ATUALIZADO`, `PROJETO_FINALIZADO` |
| `eventos-recomendacao` | evento | api → notificações | recomendação, convite aceito/recusado, membro substituído, equipe confirmada |
| `cinebridge.configuracao` | exchange *fanout* **(Atividade 5)** | governança → todas as instâncias de todos os serviços | `{ tipo: "estrategia" \| "cache" \| "amostragem", ... }`; cada instância cria a sua fila exclusiva `configuracao.<servico>.<id>` (seção 12.3) |

Todas as filas são **duráveis**, as mensagens são **persistentes** e a publicação espera a **confirmação do broker**. Os consumidores usam **ack manual**: se o processamento falhar, a mensagem de evento vai para a dead-letter queue `<fila>.dlq` em vez de se perder. As requisições RPC expiram junto com o tempo limite (padrão 5 s, variável `RPC_TIMEOUT_MS`).

**Exceção (Atividade 5):** as filas de configuração (`configuracao.<servico>.<id>`) são **temporárias** (exclusivas, não duráveis, com mensagens não persistentes e sem *ack*): só interessa a ordem "de agora" e a fila some quando a instância encerra.

### 5.4 O que acontece em `POST /`

1. A API valida o corpo, monta o `Projeto` e **em paralelo** (a) pede o registro do projeto ao `cinebridge-projetos` pela fila `consulta-projetos` e (b) pede os profissionais ao `cinebridge-profissionais` pela fila `consulta-profissionais`.
2. Roda a estratégia escolhida (com os decoradores pedidos, se houver; **na Atividade 5**, com o cache de recomendações por padrão, ou com a estratégia que a governança estiver impondo, se for o caso) e forma a equipe.
3. Publica o evento em `eventos-recomendacao` e grava a recomendação no `recomendacoes-db`.
4. O `cinebridge-projetos` publica `PROJETO_CRIADO` (ou `PROJETO_ATUALIZADO`); o `cinebridge-notificacoes` consome os dois eventos e grava um e-mail e uma mensagem interna por destinatário.
5. **(Atividade 5)** Durante todo o caminho a API mede a duração da operação, a nota média e a cobertura da equipe, e o **mesmo trace** segue pelas filas até os outros serviços; os logs de todos eles levam o mesmo `traceId` (seção 11).

Se o serviço de profissionais não responder, a API usa o cache e marca `degradado: true`; sem cache, devolve `503` depois do tempo limite (cerca de 10 s com o padrão), sem travar, e volta a funcionar sozinha quando o serviço retorna. Se projetos ou o banco de recomendações falharem, a equipe sai mesmo assim e `projetoRegistrado`/`persistida` vêm `false`.

O domínio não conhece o banco nem as filas: o `ServiceRecomendacao` depende da interface `ProfissionalProvider`, implementada por `ProfissionalProviderMQ` (inversão de dependência). Cache, retry e fallback continuam os mesmos.

### 5.5 Health checks

Todo serviço expõe `GET /health`: `200` só se o banco **e** o RabbitMQ respondem, senão `503` (a governança, que não tem banco, só verifica o RabbitMQ). O `docker-compose.yml` usa `curl -f http://127.0.0.1:<porta>/health` nos serviços, `pg_isready` nos bancos e `rabbitmq-diagnostics ping` no broker, e a ordem de partida respeita `depends_on` com `condition: service_healthy`. Cada serviço também tenta reconectar ao banco e ao RabbitMQ na partida e **encerra** se perder o RabbitMQ depois (o Docker o reinicia, `restart: unless-stopped`).

**(Atividade 5)** O Prometheus, o Loki e o Grafana também têm health check. A `cinebridge-governanca` só sobe depois do RabbitMQ e do Prometheus estarem saudáveis; o Grafana, depois do Prometheus e do Loki; o Alloy, depois do Loki. A API continua dependendo, para a partida, do banco de recomendações, do RabbitMQ, dos profissionais e dos projetos.

### 5.6 Decisões em relação ao enunciado

| No enunciado | No projeto | Motivo |
|---|---|---|
| Imagem base `node:18-alpine` | É o padrão; configurável com `NODE_VERSION` | Os serviços foram validados em Node 18.20.8, mas essa versão já saiu de suporte; para trocar: `NODE_VERSION=22 docker compose up -d --build` |
| `npm install` no Dockerfile | `npm ci`, em dois estágios (compila e depois instala só as dependências de produção) | Instalação reprodutível pelo `package-lock.json` e imagem final menor, rodando como usuário `node` (sem root) |
| "Arquivos `.env` para cada serviço" | `cinebridge-<serviço>/.env` e `env/*.env` (bancos e RabbitMQ) | Valores de desenvolvimento, versionados para o `docker compose up` funcionar sem configuração |
| Rede `cinebridge-net` "interna" | Rede `bridge` comum | Uma rede `internal: true` bloquearia a publicação de portas para o host; o isolamento é feito publicando as portas em `127.0.0.1` |
| Quatro containers de serviço (nomes do PDF) | `cinebridge-api`, `cinebridge-profissionais`, `cinebridge-projetos`, `cinebridge-notificacoes` | Os mesmos nomes e portas do diagrama de implantação |
| Observer para tratar os eventos recebidos | `DespachanteEventos` + `NotificadorEmail`/`NotificadorInterno` em `cinebridge-notificacoes/src/Observadores.ts` | Cada observador reage a um evento vindo da fila |

### 5.7 Decisões de implementação da Atividade 5

| Decisão | Motivo |
|---|---|
| **Grafana Alloy** lê os logs, em vez do plugin `loki-docker-driver` | o plugin exige instalação manual em cada máquina e não funciona igual no Windows; o Alloy lê o stdout dos containers pelo socket do Docker, sem nada a instalar |
| O Prometheus descobre os serviços por **DNS** (`dns_sd_configs`) | o nome do serviço na rede resolve para todos os containers com aquele alias, **inclusive as réplicas** que a governança subir |
| Ordens de configuração por **exchange fanout**, com uma fila exclusiva por instância | uma mudança chega a todas as réplicas em execução, sem a governança precisar conhecê-las |
| A CPU vem do **cAdvisor**, não dos serviços | mede o container inteiro e usa o rótulo do compose (`container_label_com_docker_compose_service`), o mesmo nome do serviço |
| A governança roda como **root** com o socket do Docker | precisa criar e remover containers e medir volumes; é o único serviço de aplicação com esse acesso (seção 12.6) |
| Cache de recomendações **ligado por padrão** (`CACHE_RECOMENDACAO_PADRAO=true`) | dá ao sistema um cache cujo desempenho a governança pode medir e ajustar; `false` volta ao comportamento anterior |
| O **trace id é o correlationId** dos logs | liga logs, métricas e traces pelo mesmo identificador, sem criar um id novo |
| Traces no Jaeger com armazenamento **Badger** em volume, expirando em 72 h | sobrevivem a reinicializações sem crescer sem limite |
| Rotação dos logs do Docker no compose (`json-file`, 3 arquivos de 10 MB) | o log de cada container não enche o disco |
| Dashboards **gerados** por `gerar_dashboards.py` | os três JSON são reproduzíveis e a configuração fica no repositório; o Grafana os carrega por provisionamento |

---

## 6. A API de recomendação (`cinebridge-api`, porta 3000)

Esta API é **a mesma das Atividades 1 a 3**: mesmos corpos e mesmos resultados. As novidades da Atividade 4 são `GET /health`, `GET /recomendacoes` e os campos `projetoRegistrado` e `persistida` na resposta. Na **Atividade 5** entrou `GET /metrics` (métricas no formato Prometheus, seção 11).

| Método e rota | Para quê |
|---|---|
| `GET /saude` | verificar se o serviço está de pé (liveness simples) |
| `GET /health` | **(Atividade 4)** verificar o serviço **e** suas dependências (banco e RabbitMQ) |
| `POST /` | recomendar uma equipe para um projeto |
| `POST /equipe/substituir` | trocar o profissional de um papel, mantendo os demais |
| `POST /convites/responder` | aceitar (confirma) ou recusar (substitui) uma sugestão |
| `GET /recomendacoes?projetoId=` | **(Atividade 4)** histórico das recomendações gravadas no `recomendacoes-db` |
| `GET /metrics` | **(Atividade 5)** métricas no formato Prometheus (texto, não JSON); todos os serviços têm |

### 6.0 Configuração no Insomnia, Postman, Bruno ou Thunder Client

1. Suba o sistema (`docker compose up -d --build`, seção 3). O endereço base da API é `http://localhost:3000`.
2. Crie uma requisição com o método e a URL da tabela acima (ex.: `POST http://localhost:3000/`).
3. Em **Body**, escolha **JSON** (no Postman: *raw* + *JSON*) e cole o corpo do exemplo. O cabeçalho `Content-Type: application/json` é colocado automaticamente; se a ferramenta não colocar, adicione-o.
4. Envie e compare com o "resultado esperado" abaixo de cada exemplo.

Regras para o JSON colado funcionar:

- Cole **sem alterar os acentos**: `"tipo"` usa `"FICÇÃO"` e `"ANIMAÇÃO"`, e `"genero"` usa `"AÇÃO"`.
- JSON não aceita comentários nem vírgula sobrando no fim.
- `GET /saude` e `GET /health` não têm corpo.

**Atalho:** os exemplos por tipo de projeto estão prontos em `exemplos/` (`projeto.json`, `documentario.json`, `animacao.json`, `publicitario.json`). Na pasta `AV5`:

```bash
curl -X POST http://localhost:3000/ -H "Content-Type: application/json" -d @exemplos/projeto.json
```

No PowerShell: `Invoke-RestMethod -Uri http://localhost:3000/ -Method Post -ContentType 'application/json' -InFile .\exemplos\projeto.json | ConvertTo-Json -Depth 8`.

> **Sobre os resultados esperados:** os nomes e ids abaixo vêm dos dados do seed (32 profissionais criados na primeira execução). Eles só se repetem se os bancos foram populados por esse seed e você não alterou os dados (por exemplo, cadastrar um profissional novo em `POST /profissionais` pode mudar quem a estratégia escolhe; para voltar ao seed, `docker compose down -v` e `docker compose up -d --build`). Os exemplos desta seção foram conferidos na Atividade 4 contra a versão em microsserviços, com bancos recém-criados, e bateram com os resultados esperados descritos aqui (as mesmas equipes, ids e status). Na Atividade 5 o seed e os algoritmos de recomendação **não foram alterados**, então os resultados continuam os mesmos; para conferir no seu ambiente, rode `node scripts/e2e.mjs` (seção 9.1). Todos os exemplos usam `prazo` em março ou junho de 2026, dentro da janela de disponibilidade dos profissionais do seed.

### 6.1 `GET /saude` e `GET /health`

`GET /saude` não tem corpo. Resposta esperada: `200` com

```json
{ "status": "ok" }
```

`GET /health` (usado pelo `healthcheck` do Docker Compose) também não tem corpo e responde `200` com o estado das dependências, ou `503` se o banco ou o RabbitMQ estiverem fora do ar:

```json
{ "status": "ok", "servico": "cinebridge-api", "dependencias": { "banco": "up", "rabbitmq": "up" } }
```

Os outros serviços têm o mesmo `/health` nas portas 3001, 3002 e 3003, e a governança também, na 3004 (ela só verifica o RabbitMQ, pois não tem banco).

**(Atividade 5)** `GET /metrics`, em qualquer porta de serviço, também não tem corpo e devolve **texto** no formato Prometheus (`Content-Type: text/plain`), por exemplo:

```
# TYPE cinebridge_http_requisicoes_total counter
cinebridge_http_requisicoes_total{metodo="GET",rota="/health",status="200"} 12
```

A lista das métricas está na seção 11.2.

### 6.2 `POST /` (recomendar uma equipe)

**Campos do corpo**

| Campo | Obrigatório | Descrição |
|---|---|---|
| `id` | sim | número do projeto |
| `genero` | sim | `COMEDIA`, `AÇÃO`, `TERROR` ou `DRAMA` |
| `tipo` | sim | `DOCUMENTARIO`, `FICÇÃO`, `ANIMAÇÃO` ou `PUBLICITARIO`. **Escolhe a fábrica** |
| `duracaoMin`, `orcamento` | sim | números maiores que 0 |
| `prazo` | sim | data ISO, ex.: `2026-03-10T00:00:00.000Z`. Só entram profissionais disponíveis nessa data |
| `competencias` | sim | papéis exigidos, cada um com a lista `{nome, nivel 1-5}` |
| `pesos` | não | importância de cada papel (padrão 1). Divide o orçamento por papel e pesa a nota em `regrasdeorcamento` |
| `estrategia` | sim | `similiaridadecosseno`, `filtragemcolaborativa` ou `regrasdeorcamento` |
| `parametros` | não | ajustes do algoritmo e, opcionalmente, a pilha de decoradores (ver Apêndice A.3) |
| `detalhes` | não | atributos específicos do tipo (`DOCUMENTARIO`: `tema`, `entrevistados`; `ANIMAÇÃO`: `tecnica`, `cenas`; `PUBLICITARIO`: `cliente`, `veiculos`; ignorados em `FICÇÃO`) |

**Papéis aceitos** (valor ou nome do enum): `DIRETOR`, `DIRETOR DE FOTOGRAFIA` (ou `DIRETOR_FOTOGRAFIA`), `SONOPLASTA`, `EDITOR`, `ROTEIRISTA`, `EFEITOS VISUAIS` (ou `EFEITOS_VISUAIS`).

**Estratégias e parâmetros**

| Estratégia | Como escolhe | Parâmetros |
|---|---|---|
| `similiaridadecosseno` | similaridade entre as competências exigidas e as do profissional | `limiarMinimo` (0 a 1, padrão 0) |
| `filtragemcolaborativa` | maior média de avaliações recebidas no papel | `minAvaliacoes` (padrão 1) |
| `regrasdeorcamento` | maximiza a nota total respeitando o orçamento (otimização inteira) | `usarPesos` (padrão true), `topPorPapel` (padrão 50) |

Para ver o Strategy funcionando, envie o mesmo projeto trocando só `estrategia` e compare os profissionais devolvidos. Os exemplos com `decoradores` estão no Apêndice A.3.

> **(Atividade 5) Duas coisas que podem mexer nos resultados:**
>
> - **Cache por padrão.** Pedidos idênticos (mesmo projeto e mesmos candidatos) são respondidos pelo cache por até 60 s (`CACHE_TTL_MS`). A equipe devolvida é a mesma que seria calculada; mudando qualquer dado que entra na chave (orçamento, prazo, competências, ou um profissional novo no banco) o pedido é recalculado. `CACHE_ATIVO=false` desliga.
> - **Estratégia imposta pela governança.** Se o recomendador principal ficar lento (acima de 2 s por mais de 5 min), a governança manda a API usar `regrasdeorcamento` em **todos** os pedidos, **qualquer que seja o campo `estrategia`**, e os `parametros` específicos do algoritmo original são ignorados (`decoradores` e `cache` continuam valendo). Isso dura até ela liberar (10 min depois, por padrão). Com poucas requisições manuais isso não acontece, pois exige 5 minutos contínuos de latência alta; quando acontece, aparece em `GET http://localhost:3004/auditoria` e na métrica `cinebridge_config_estrategia_forcada` da API (seção 12).

#### Exemplo 1: ficção, estratégia `similiaridadecosseno`

Resultado esperado: `200`, `status: "formada"`, DIRETOR: 1 Ana Lima, EDITOR: 3 Fernanda Oliveira, SONOPLASTA: 15 Patrícia Almeida, todos com `confirmado: false`.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 }
}
```

#### Exemplo 2: o mesmo projeto com `filtragemcolaborativa`

Só mudam `estrategia` e `parametros`. Resultado esperado: DIRETOR: 25 Letícia Dias, EDITOR: 1 Ana Lima, SONOPLASTA: 13 Larissa Melo. A troca de estratégia mudou a equipe.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "filtragemcolaborativa",
  "parametros": { "minAvaliacoes": 1 }
}
```

#### Exemplo 3: o mesmo projeto com `regrasdeorcamento`

Resultado esperado: DIRETOR: 1 Ana Lima, EDITOR: 2 Carlos Ribeiro, SONOPLASTA: 3 Fernanda Oliveira.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "regrasdeorcamento",
  "parametros": { "usarPesos": true, "topPorPapel": 50 }
}
```

#### Exemplo 4: documentário (`DOCUMENTARIO`)

Resultado esperado: `formada`, DIRETOR: 18 Diego Rocha, EDITOR: 3 Fernanda Oliveira, ROTEIRISTA: 2 Carlos Ribeiro. No log da API (`docker compose logs cinebridge-api`) aparece `NOTIFICADOR-DOCUMENTARIO`.

```json
{
  "id": 2,
  "genero": "DRAMA",
  "tipo": "DOCUMENTARIO",
  "duracaoMin": 60,
  "orcamento": 90000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "ROTEIRISTA": [{ "nome": "Roteiro", "nivel": 3 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": {
    "tema": "Rios do Brasil",
    "entrevistados": ["Ana Lima", "Carlos Souza"]
  }
}
```

#### Exemplo 5: animação (`ANIMAÇÃO`)

Resultado esperado: `formada`, DIRETOR: 18 Diego Rocha, EFEITOS VISUAIS: 3 Fernanda Oliveira.

```json
{
  "id": 3,
  "genero": "COMEDIA",
  "tipo": "ANIMAÇÃO",
  "duracaoMin": 15,
  "orcamento": 120000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 4 }],
    "EFEITOS_VISUAIS": [{ "nome": "Efeitos Visuais", "nivel": 5 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": { "tecnica": "3D", "cenas": 24 }
}
```

#### Exemplo 6: publicitário (`PUBLICITARIO`)

Resultado esperado: `formada`, DIRETOR: 18 Diego Rocha, DIRETOR DE FOTOGRAFIA: 4 João Gomes.

```json
{
  "id": 4,
  "genero": "AÇÃO",
  "tipo": "PUBLICITARIO",
  "duracaoMin": 1,
  "orcamento": 60000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 4 }],
    "DIRETOR_FOTOGRAFIA": [{ "nome": "Fotografia", "nivel": 5 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": { "cliente": "Marca X", "veiculos": ["TV", "Internet"] }
}
```

#### Exemplo 7: o Abstract Factory em ação (documentário sem editor)

O pedido só tem DIRETOR. Resultado esperado: `200` com `"status": "inconsistente"` (o validador de documentário exige um editor).

```json
{
  "id": 2,
  "genero": "DRAMA",
  "tipo": "DOCUMENTARIO",
  "duracaoMin": 60,
  "orcamento": 90000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": {
    "tema": "Rios do Brasil",
    "entrevistados": ["Ana Lima", "Carlos Souza"]
  }
}
```

Agora o **mesmo pedido** com `"tipo": "FICÇÃO"`. Resultado esperado: `"status": "formada"`. Só a fábrica mudou.

```json
{
  "id": 2,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 60,
  "orcamento": 90000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": {
    "tema": "Rios do Brasil",
    "entrevistados": ["Ana Lima", "Carlos Souza"]
  }
}
```

#### Resposta (formato)

```json
{
  "Recomendacao": {
    "dataFormacao": "2026-10-18T17:40:00.000Z",
    "status": "formada",
    "membrosEquipe": [
      { "papel": "DIRETOR", "confirmado": false, "profissional": { "id": "1", "nome": "Ana Lima", "precoMedio": 3000 } }
    ]
  },
  "degradado": false,
  "projetoRegistrado": true,
  "persistida": true
}
```

(O `profissional` vem com mais campos: competências, disponibilidade e avaliações.)

| `status` | Significado |
|---|---|
| `formada` | todos os papéis preenchidos e dentro do orçamento |
| `parcial` | algum papel exigido ficou sem profissional elegível |
| `acima_do_orcamento` | o custo da equipe passou do orçamento |
| `confirmada` | todos os membros aceitaram o convite |
| `inconsistente` | a equipe está completa e no orçamento, mas o validador do tipo reprovou (ex.: documentário sem editor) |

`degradado: true` indica que o serviço de profissionais não respondeu e a resposta usou os últimos dados em cache.

`projetoRegistrado` e `persistida` **(Atividade 4)** dizem se o `cinebridge-projetos` registrou o projeto e se a recomendação foi gravada no `recomendacoes-db`. Se um deles estiver fora do ar a equipe é devolvida mesmo assim e o campo vem `false`; `POST /equipe/substituir` e `POST /convites/responder` trazem apenas `persistida`.

### 6.3 `POST /equipe/substituir`

O serviço **não guarda estado**: a equipe atual vai no corpo, em `equipe` (papel → `profissionalId`). Os ids devem existir no banco (o seed cria de 1 a 32). Use os ids devolvidos pelo `POST /`. Só o `papel` indicado é recalculado; quem já está na equipe ou em `rejeitados` não volta. O campo `parametros.decoradores` também funciona aqui.

#### Exemplo 1: trocar a SONOPLASTA

Resultado esperado: DIRETOR: 1 Ana Lima, EDITOR: 3 Fernanda Oliveira, SONOPLASTA: 25 Letícia Dias (SONOPLASTA passa de 15 para 25; DIRETOR e EDITOR continuam).

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 },
  "equipe": {
    "DIRETOR": { "profissionalId": "1" },
    "EDITOR": { "profissionalId": "3" },
    "SONOPLASTA": { "profissionalId": "15" }
  },
  "papel": "SONOPLASTA",
  "rejeitados": []
}
```

#### Exemplo 2: trocar de novo, rejeitando a Letícia

Resultado esperado: DIRETOR: 1 Ana Lima, EDITOR: 3 Fernanda Oliveira, SONOPLASTA: 2 Carlos Ribeiro.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 },
  "equipe": {
    "DIRETOR": { "profissionalId": "1" },
    "EDITOR": { "profissionalId": "3" },
    "SONOPLASTA": { "profissionalId": "15" }
  },
  "papel": "SONOPLASTA",
  "rejeitados": ["25"]
}
```

#### Exemplo 3: trocar o EDITOR de um documentário

Resultado esperado: DIRETOR: 18 Diego Rocha, EDITOR: 13 Larissa Melo, ROTEIRISTA: 2 Carlos Ribeiro. O projeto continua `DOCUMENTARIO` e `formada`.

```json
{
  "id": 2,
  "genero": "DRAMA",
  "tipo": "DOCUMENTARIO",
  "duracaoMin": 60,
  "orcamento": 90000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "ROTEIRISTA": [{ "nome": "Roteiro", "nivel": 3 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": {
    "tema": "Rios do Brasil",
    "entrevistados": ["Ana Lima", "Carlos Souza"]
  },
  "equipe": {
    "DIRETOR": { "profissionalId": "18" },
    "EDITOR": { "profissionalId": "3" },
    "ROTEIRISTA": { "profissionalId": "2" }
  },
  "papel": "EDITOR",
  "rejeitados": []
}
```

> **Dica:** nem todo papel tem substituto em qualquer data. Se der `422 Nenhum profissional elegível`, ninguém disponível no `prazo` atende ao papel e ao orçamento restante: aumente o `orcamento`, mude o `prazo` ou tire o `limiarMinimo` de `parametros`.

### 6.4 `POST /convites/responder`

Mesmo corpo da substituição, mais `"aceito": true` ou `false`.

- `true`: o membro fica `confirmado`. Quando todos confirmam, o status vira `confirmada` e é emitido o evento `Equipe Confirmada`.
- `false`: o convite é marcado como recusado e o papel é substituído automaticamente.

#### Exemplo 1: o EDITOR aceita

Resultado esperado: DIRETOR: 1 Ana Lima, EDITOR: 3 Fernanda Oliveira (confirmado), SONOPLASTA: 15 Patrícia Almeida, status `formada`.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 },
  "equipe": {
    "DIRETOR": { "profissionalId": "1" },
    "EDITOR": { "profissionalId": "3" },
    "SONOPLASTA": { "profissionalId": "15" }
  },
  "papel": "EDITOR",
  "aceito": true
}
```

#### Exemplo 2: a SONOPLASTA recusa

Resultado esperado: DIRETOR: 1 Ana Lima, EDITOR: 3 Fernanda Oliveira, SONOPLASTA: 25 Letícia Dias.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 },
  "equipe": {
    "DIRETOR": { "profissionalId": "1" },
    "EDITOR": { "profissionalId": "3" },
    "SONOPLASTA": { "profissionalId": "15" }
  },
  "papel": "SONOPLASTA",
  "aceito": false,
  "rejeitados": []
}
```

#### Exemplo 3: o último membro aceita (equipe confirmada)

Os outros dois já chegam com `"confirmado": true`. Resultado esperado: DIRETOR: 1 Ana Lima (confirmado), EDITOR: 3 Fernanda Oliveira (confirmado), SONOPLASTA: 15 Patrícia Almeida (confirmado), `"status": "confirmada"`.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 },
  "equipe": {
    "DIRETOR": { "profissionalId": "1", "confirmado": true },
    "EDITOR": { "profissionalId": "3", "confirmado": true },
    "SONOPLASTA": { "profissionalId": "15" }
  },
  "papel": "SONOPLASTA",
  "aceito": true
}
```

#### Exemplo 4: a ROTEIRISTA de um documentário recusa

Resultado esperado: DIRETOR: 18 Diego Rocha, EDITOR: 3 Fernanda Oliveira, ROTEIRISTA: 29 Tatiane Martins.

```json
{
  "id": 2,
  "genero": "DRAMA",
  "tipo": "DOCUMENTARIO",
  "duracaoMin": 60,
  "orcamento": 90000,
  "prazo": "2026-06-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "ROTEIRISTA": [{ "nome": "Roteiro", "nivel": 3 }]
  },
  "estrategia": "similiaridadecosseno",
  "detalhes": {
    "tema": "Rios do Brasil",
    "entrevistados": ["Ana Lima", "Carlos Souza"]
  },
  "equipe": {
    "DIRETOR": { "profissionalId": "18" },
    "EDITOR": { "profissionalId": "3" },
    "ROTEIRISTA": { "profissionalId": "2" }
  },
  "papel": "ROTEIRISTA",
  "aceito": false,
  "rejeitados": []
}
```

### 6.5 Erros

| Código | Quando |
|---|---|
| 400 | corpo inválido, estratégia, papel ou **decorator** desconhecido |
| 422 | regra de negócio: ninguém elegível, sem substituto, orçamento restante esgotado |
| 502 | o outro serviço respondeu com erro pela fila |
| 503 | serviço de profissionais sem resposta no tempo limite (e sem cache), ou, no código, adaptador não configurado |

Todos devolvem `{ "status": "error", "mensagem": "..." }`.

#### Corpos para provocar cada erro

**400** (estratégia inexistente), `POST /`: é o exemplo 1 com `"estrategia": "xpto"`. Resposta: `{"status":"error","mensagem":"body/estrategia must be equal to one of the allowed values"}`.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "xpto",
  "parametros": { "limiarMinimo": 0.2 }
}
```

**400** (decorator inexistente), `POST /`: é o exemplo 1 com `"decoradores": ["inexistente"]`. Resposta: `{"status":"error","mensagem":"Decorator desconhecido: \"inexistente\". Use: cache, auditoria, compressao"}`.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2, "decoradores": ["inexistente"] }
}
```

**422** (orçamento baixo demais), `POST /`: é o exemplo 1 com `"orcamento": 100`. Resposta: `{"status":"error","mensagem":"Nenhum profissional elegível para os papéis do projeto (verifique orçamento e prazo)"}`.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 100,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": { "limiarMinimo": 0.2 }
}
```

---

## 7. Os outros serviços e o script de teste (Atividades 4 e 5)

### 7.1 Endpoints dos outros serviços

Além da API de recomendação, cada serviço tem o seu REST. Todos têm `GET /health` e `GET /metrics` (esta última, **Atividade 5**).

| Serviço | Método e rota | Para quê |
|---|---|---|
| `cinebridge-profissionais` (3001) | `GET /profissionais` e `GET /profissionais/:id` | listar e buscar |
| | `POST /profissionais` | cadastrar um profissional |
| `cinebridge-projetos` (3002) | `GET /projetos` e `GET /projetos/:id` | listar e buscar |
| | `POST /projetos` | criar um projeto |
| | `PUT /projetos/:id` | atualizar campos de um projeto em andamento |
| | `POST /projetos/:id/finalizar` | finalizar o projeto |
| `cinebridge-notificacoes` (3003) | `GET /notificacoes?limite=N` | últimas notificações geradas (1 a 200, padrão 50) |
| `cinebridge-api` (3000) | `GET /recomendacoes?projetoId=N` | histórico gravado no `recomendacoes-db` |
| `cinebridge-governanca` (3004) | `GET /auditoria?limite=N` | **(Atividade 5)** decisões das regras, da mais nova para a mais antiga (1 a 200, padrão 50) |
| | `GET /estado` | **(Atividade 5)** visão atual da governança: simulação, cache, retenção e regras |

Cada um dos exemplos abaixo mostra o corpo (quando há) e o resultado esperado. Usam os mesmos cabeçalhos da seção 6.0 (`Content-Type: application/json`).

#### Exemplo 1: cadastrar profissional (`POST http://localhost:3001/profissionais`)

Resultado esperado: `201`, com o profissional criado (o `id` é o próximo da sequência, `33` num banco recém-criado), `competencias` com `Direção` nível 4 e `avaliacoes` vazia.

```json
{
  "nome": "Teste Silva",
  "disponibilidadeInicio": "2026-01-01T00:00:00Z",
  "disponibilidadeFinal": "2026-12-31T00:00:00Z",
  "precoMedio": 5000,
  "competencias": [
    { "nome": "Direção", "nivel": 4 }
  ]
}
```

> Um profissional novo entra no conjunto que as estratégias avaliam e pode passar a ser escolhido nas recomendações (por exemplo como DIRETOR), mudando os "resultados esperados" das seções 6.2 a 6.4. Para voltar ao seed: `docker compose down -v` e `docker compose up -d --build`.

**Exemplo 1b, `400`** (corpo incompleto), mesma rota: `{ "nome": "x" }`. Resposta: `{"status":"error","mensagem":"body must have required property 'disponibilidadeInicio'"}`.

**Exemplo 1c, `422`** (disponibilidade invertida), mesma rota, o corpo do exemplo 1 com `"disponibilidadeFinal": "2025-01-01T00:00:00Z"`. Resposta: `{"status":"error","mensagem":"A disponibilidade final deve ser posterior à inicial"}`.

**Exemplo 1d, `404`:** `GET http://localhost:3001/profissionais/999` responde `{"status":"error","mensagem":"Profissional não encontrado"}`.

#### Exemplo 2: criar projeto (`POST http://localhost:3002/projetos`)

Resultado esperado: `201`, `"status": "EM_ANDAMENTO"`. Gêneros e tipos aceitos são os mesmos da seção 6.2. O `id` é informado por você (é o mesmo usado em `POST /` da API).

```json
{
  "id": 500,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 200000,
  "prazo": "2027-01-10T00:00:00.000Z"
}
```

Depois do `201`, o `cinebridge-notificacoes` recebe o evento `PROJETO_CRIADO` e grava um e-mail e uma mensagem interna (confira em `GET http://localhost:3003/notificacoes?limite=5`).

| Chamada | Resultado esperado |
|---|---|
| o mesmo `POST /projetos` de novo | `422` `{"status":"error","mensagem":"Projeto 500 já existe"}` |
| `POST /projetos` com `{"id":6}` | `400` (faltam campos obrigatórios) |
| `PUT http://localhost:3002/projetos/500` com `{"orcamento":250000}` | `200`, projeto com o orçamento novo; gera `PROJETO_ATUALIZADO` |
| `POST http://localhost:3002/projetos/500/finalizar` (sem corpo) | `200`, `"status": "FINALIZADO"`; gera `PROJETO_FINALIZADO` |
| `POST .../projetos/500/finalizar` de novo | `422` `"Projeto 500 já foi finalizado"` |
| `PUT .../projetos/500` depois de finalizado | `422` `"Projeto 500 já foi finalizado"` |
| `GET http://localhost:3002/projetos/999` | `404` `"Projeto não encontrado"` |

#### Exemplo 3: ver que a recomendação registrou o projeto pela fila

Antes: `GET http://localhost:3002/projetos/1` devolve o projeto do seed (`"genero":"COMEDIA"`, `"orcamento":150000`, `"dados":null`). Envie `POST /` com o exemplo 1 da seção 6.2 e repita o `GET`: o projeto passa a ter `"genero":"DRAMA"`, `"duracaoMin":90`, o prazo de março de 2026 e `"dados"` preenchido com a estratégia, os pesos e as competências. Foi a API que mandou o projeto pela fila `consulta-projetos`.

#### Exemplo 4: histórico e notificações da recomendação

`GET http://localhost:3000/recomendacoes?projetoId=1` devolve uma linha por operação (`RECOMENDACAO`, `SUBSTITUICAO`, `CONVITE_ACEITO`, `CONVITE_RECUSADO`), da mais nova para a mais antiga, cada uma com a equipe e a lista de profissionais. `GET http://localhost:3003/notificacoes?limite=20` mostra os e-mails e mensagens internas (`canal` `EMAIL` ou `INTERNA`), um par por membro da equipe a cada evento. `GET .../notificacoes?limite=0` responde `400`.

### 7.2 Todas as chamadas de uma vez (script de teste)

Cole no **Git Bash, Linux ou Mac**, na pasta `AV5`, com o sistema no ar (`docker compose up -d --build`). No PowerShell o JSON entre aspas não funciona; use o Git Bash. Ele roda **todas** as rotas e mostra o status de cada uma; o número entre parênteses no título é o status esperado (`[HTTP ...]`). Se todos baterem, está tudo funcionando.

```bash
t() { echo "### $1"; shift; curl -s -m 20 -w '\n[HTTP %{http_code}]\n' "$@" | cut -c1-200; echo; }
H='Content-Type: application/json'
P='"id":1,"genero":"DRAMA","tipo":"FICÇÃO","duracaoMin":90,"orcamento":150000,"prazo":"2026-03-10T00:00:00.000Z","competencias":{"DIRETOR":[{"nome":"Direção","nivel":5}],"EDITOR":[{"nome":"Edição","nivel":4}],"SONOPLASTA":[{"nome":"Som","nivel":5}]},"pesos":{"DIRETOR":3,"EDITOR":2,"SONOPLASTA":1},"estrategia":"similiaridadecosseno"'
EQ='{"DIRETOR":{"profissionalId":1},"EDITOR":{"profissionalId":2},"SONOPLASTA":{"profissionalId":3}}'

t "health api (200)"            localhost:3000/health
t "health profissionais (200)"  localhost:3001/health
t "health projetos (200)"       localhost:3002/health
t "health notificacoes (200)"   localhost:3003/health
t "health governanca (200)"     localhost:3004/health

t "lista profissionais (200)"   localhost:3001/profissionais
t "profissional 1 (200)"        localhost:3001/profissionais/1
t "profissional 999 (404)"      localhost:3001/profissionais/999
t "cadastrar profissional (201)" -X POST localhost:3001/profissionais -H "$H" -d '{"nome":"Teste Silva","disponibilidadeInicio":"2026-01-01T00:00:00Z","disponibilidadeFinal":"2026-12-31T00:00:00Z","precoMedio":5000,"competencias":[{"nome":"Direção","nivel":4}]}'
t "cadastrar invalido (400)"    -X POST localhost:3001/profissionais -H "$H" -d '{"nome":"x"}'

t "lista projetos (200)"        localhost:3002/projetos
t "projeto 1 (200)"             localhost:3002/projetos/1
t "criar projeto 500 (201)"     -X POST localhost:3002/projetos -H "$H" -d '{"id":500,"genero":"DRAMA","tipo":"FICÇÃO","duracaoMin":90,"orcamento":200000,"prazo":"2027-01-10T00:00:00.000Z"}'
t "criar duplicado (422)"       -X POST localhost:3002/projetos -H "$H" -d '{"id":500,"genero":"DRAMA","tipo":"FICÇÃO","duracaoMin":90,"orcamento":200000,"prazo":"2027-01-10T00:00:00.000Z"}'
t "atualizar projeto 500 (200)" -X PUT localhost:3002/projetos/500 -H "$H" -d '{"orcamento":250000}'
t "finalizar projeto 500 (200)" -X POST localhost:3002/projetos/500/finalizar
t "finalizar de novo (422)"     -X POST localhost:3002/projetos/500/finalizar

t "recomendacao projeto (200)"       -X POST localhost:3000/ -H "$H" -d @exemplos/projeto.json
t "recomendacao documentario (200)"  -X POST localhost:3000/ -H "$H" -d @exemplos/documentario.json
t "recomendacao animacao (200)"      -X POST localhost:3000/ -H "$H" -d @exemplos/animacao.json
t "recomendacao publicitario (200)"  -X POST localhost:3000/ -H "$H" -d @exemplos/publicitario.json
t "recomendacao invalida (400)"      -X POST localhost:3000/ -H "$H" -d '{"id":1}'
t "substituir editor (200)"     -X POST localhost:3000/equipe/substituir -H "$H" -d "{$P,\"equipe\":$EQ,\"papel\":\"EDITOR\"}"
t "convite aceito (200)"        -X POST localhost:3000/convites/responder -H "$H" -d "{$P,\"equipe\":$EQ,\"papel\":\"DIRETOR\",\"aceito\":true}"
t "convite recusado (200)"      -X POST localhost:3000/convites/responder -H "$H" -d "{$P,\"equipe\":$EQ,\"papel\":\"DIRETOR\",\"aceito\":false}"

sleep 2
t "historico no recomendacoes-db (200)"  "localhost:3000/recomendacoes?projetoId=1"
t "projeto 1 registrado pela fila (200)" localhost:3002/projetos/1
t "notificacoes geradas (200)"           "localhost:3003/notificacoes?limite=5"
t "auditoria da governanca (200)"         "localhost:3004/auditoria?limite=5"
t "estado da governanca (200)"            localhost:3004/estado
echo "### flags da recomendacao (esperado: degradado:false, projetoRegistrado:true, persistida:true)"
curl -s -X POST localhost:3000/ -H "$H" -d @exemplos/projeto.json | grep -o '"degradado.*'
```

Observações sobre o script:

- Ele grava dados de teste (profissional "Teste Silva", projeto 500, registros de histórico e notificações). Para limpar tudo: `docker compose down -v`.
- O `cut -c1-200` encurta só o corpo de cada resposta (o `[HTTP ...]` fica numa linha própria e sempre aparece); tire o `cut` se quiser ver o JSON completo.
- Os ids de `EQ` (1, 2 e 3) existem no seed. Para usar a equipe real de uma recomendação, copie os ids da resposta do `POST /`.
- O `-d @exemplos/...` lê o arquivo relativo à pasta onde você está; por isso o script deve ser colado na pasta `AV5`.

---

## 8. Eventos, notificações e auditoria

Cada ação gera uma linha JSON no console (na **Atividade 5** com os campos padrão `nivel`, `timestamp`, `servico`, `correlationId`/`traceId` e `mensagem`; veja a seção 11.3), por exemplo:

```json
{"nivel":"info","timestamp":"...","servico":"cinebridge-api","correlationId":"...","traceId":"...","evento":"auditoria","observador":"LOG AUDITORIA","tipoEvento":"Convite Recusado","origem":"Sistema Recomendação","statusEquipe":"formada","membros":[...],"mensagem":"auditoria"}
```

Além do log `auditoria` dos observadores, o `AuditoriaDecorator` (Apêndice A.3), quando pedido na requisição, gera a linha `auditoria_recomendacao`.

Tipos de evento: `Recomendação de Equipe`, `Convite Aceito`, `Convite Recusado`, `Membro Substituído`, `Equipe Confirmada`.

**(Atividade 5)** Um terceiro observador da API, o `ObservadorMetricas` (`Observer/ObservadorMetricas.ts`), transforma os mesmos eventos em **métricas**: `cinebridge_recomendacoes_geradas_total{status}`, `cinebridge_convites_total{resultado}`, `cinebridge_membros_substituidos_total`, `cinebridge_equipes_confirmadas_total` e `cinebridge_equipe_formacao_segundos` (tempo entre a primeira recomendação de um projeto e a confirmação de toda a equipe). São elas que alimentam o dashboard *Inteligência de Negócio* (seção 11.5).

**Entre serviços, quem entrega os eventos é o RabbitMQ.** No `main.ts` da API o `PublicadorEventos` usa o `BarramentoRabbitMQ` (`integracao/`), outra implementação de `BarramentoEventos`, que publica cada evento na fila `eventos-recomendacao`. O `cinebridge-notificacoes` consome essa fila (e `eventos-projetos`), grava uma notificação de **e-mail** e uma **interna** por destinatário e as expõe em `GET http://localhost:3003/notificacoes`. Os eventos de projeto (`PROJETO_CRIADO`, `PROJETO_ATUALIZADO`, `PROJETO_FINALIZADO`) saem do `cinebridge-projetos`.

Dentro do processo da API ainda é possível assinar os eventos pelo barramento local (o `BarramentoEmMemoria`, usado nos testes):

```ts
barramento.assinar("Equipe Confirmada", (evento) => { /* gerência de projetos, financeiro */ });
barramento.assinar("*", (evento) => { /* todos os eventos */ });
```

---

## 9. Testes

Cada serviço é um projeto npm independente: rode os comandos **dentro da pasta dele**.

```bash
cd cinebridge-api            # ou cinebridge-profissionais | cinebridge-projetos | cinebridge-notificacoes | cinebridge-governanca
npm ci
npm test                     # testes unitários
npm run test:cov             # com cobertura (mínimo no jest.config.js: 80% de instruções, linhas e funções; 70% de ramos)
npm run typecheck            # TypeScript em modo estrito
```

| Serviço | Testes |
|---|---|
| `cinebridge-api` | 207 (176 da Atividade 4, com o domínio das Atividades 1 a 3, + 31 da Atividade 5: configuração dinâmica, cache, métricas, logs e traces) |
| `cinebridge-profissionais` | 29 (11 + 18 da Atividade 5) |
| `cinebridge-projetos` | 33 (15 + 18 da Atividade 5) |
| `cinebridge-notificacoes` | 24 (7 + 17 da Atividade 5) |
| `cinebridge-governanca` | 50 (**Atividade 5**: as 4 regras, o publicador, a observabilidade e a infraestrutura) |

Total: **343 testes**. Ao atualizar este tutorial, todos passaram e a cobertura de instruções ficou em 97,9% (api), 95,5% (profissionais), 96,1% (projetos), 94,9% (notificações) e 91,6% (governança).

### 9.1 Rodar todos os testes ao mesmo tempo

Os cinco serviços são projetos independentes, então "todos de uma vez" significa rodar a suíte de cada pasta. Na pasta `AV5`:

**Linux, Mac ou Git Bash (Windows): os 4 em paralelo**

```bash
for s in api profissionais projetos notificacoes governanca; do (cd cinebridge-$s && npm ci && npm test) & done; wait
```

As cinco saídas se misturam no terminal; cada serviço termina com a sua linha `Tests: X passed, X total` (esperado: **207** na api, **29** em profissionais, **33** em projetos, **24** em notificações e **50** na governança).

**Windows (PowerShell): em sequência**

```powershell
foreach ($s in "api","profissionais","projetos","notificacoes","governanca") { Push-Location cinebridge-$s; npm ci; npm test; Pop-Location }
```

**Com cobertura e conferência de tipos nos 5 serviços** (falha se a cobertura ficar abaixo de 80%):

```bash
for s in api profissionais projetos notificacoes governanca; do (cd cinebridge-$s && npm run typecheck && npm run test:cov) || break; done
```

**O sistema inteiro, de ponta a ponta** (com `docker compose up -d --build` rodando; precisa só de Node 18+):

```bash
node scripts/e2e.mjs
```

Ele confere, nesta ordem:

1. os 4 `/health` dos serviços de negócio;
2. `GET /profissionais`;
3. a recomendação consultando os profissionais pela fila (`degradado: false`, `projetoRegistrado: true`, `persistida: true`);
4. os efeitos assíncronos: o projeto gravado no `projetos-db`, o histórico no `recomendacoes-db` e os e-mails e mensagens internas;
5. o ciclo criar/finalizar projeto gerando os eventos e as notificações;
6. **(Atividade 5) a observabilidade:** `GET /metrics` de cada serviço (com a métrica HTTP, o heap do Node e a métrica de negócio do serviço), o Prometheus coletando os 5 serviços, o RabbitMQ e o cAdvisor, uma métrica de negócio chegando ao Prometheus, o Loki recebendo os logs JSON da API, o Jaeger mostrando **um** trace que atravessa API e profissionais, e o Grafana com os 3 dashboards e as 3 fontes de dados;
7. **(Atividade 5) a governança:** `/health` e `GET /auditoria`; depois publica ordens no exchange `cinebridge.configuracao` (pela API HTTP do RabbitMQ, com `guest`/`guest`, ou `RABBITMQ_USER`/`RABBITMQ_PASS`) e confere que a API **troca a estratégia** e **reconfigura o cache** em tempo de execução, que um pedido de `similiaridadecosseno` passa a ser atendido por `regrasdeorcamento`, e que a mudança fica registrada nos logs. No fim ele **restaura** a estratégia (liberada) e o cache (60 s, 500 entradas).

Os passos 6 e 7 esperam até cerca de 60 s por métricas, logs e traces, então rode o script com o sistema já no ar há alguns instantes. Os endereços são `localhost`; sobrescreva com as variáveis `API_URL`, `PROFISSIONAIS_URL`, `PROJETOS_URL`, `NOTIFICACOES_URL`, `GOVERNANCA_URL`, `PROMETHEUS_URL`, `LOKI_URL`, `JAEGER_URL`, `GRAFANA_URL` e `RABBITMQ_API_URL` (e `GRAFANA_SENHA`, se você trocou a senha). Termina com `Todos os testes passaram.` (código de saída 0) ou lista cada verificação que falhou (código 1).

| Quero testar... | Comando | Precisa de Docker? |
|---|---|---|
| a lógica de **um** serviço | `cd cinebridge-<serviço> && npm test` | não |
| a lógica de **todos** | o laço acima | não |
| o sistema **integrado** (filas, bancos, notificações, métricas, logs, traces, dashboards e governança) | `node scripts/e2e.mjs` | sim |
| **todas as rotas** com JSON (seção 7.2) | colar o script da seção 7.2 | sim |

Os testes unitários não precisam de Docker, de banco, de rede nem dos serviços no ar. Usam simuladores em memória (inclusive um broker RabbitMQ falso) e uma pasta temporária para o `AdaptadorLocal`; os testes da governança usam dublês do Prometheus, da API do Docker e do RabbitMQ, e um relógio simulado para as janelas de 5 e 10 minutos. Para rodar só um padrão: `npx jest Adapter` (ou `Composite`, `Decorator`) dentro de `cinebridge-api`. Os testes dos padrões das Atividades 1 a 3 estão descritos no Apêndice A.5.

---

## 10. Tutoriais operacionais (Atividade 4)

### A. Acompanhar as mensagens no painel do RabbitMQ

1. Abra <http://localhost:15672> e entre com `guest` / `guest`. Clique na aba **Queues and Streams**.
2. Você verá `consulta-profissionais`, `consulta-projetos`, `eventos-projetos` e `eventos-recomendacao` (e as `.dlq`). Cada fila deve ter **1 consumidor** e `Ready` em 0: os consumidores esvaziam as filas na hora.
3. Envie um `POST /` (seção 6.2) e olhe os gráficos de **Message rates**: sobe um pico em `consulta-profissionais`, `consulta-projetos`, `eventos-recomendacao` e `eventos-projetos`.
4. Durante a chamada aparecem filas `retorno.<uuid>` e depois somem: é a fila de resposta temporária, uma por requisição.
5. Se uma mensagem de evento falhar no consumidor, ela vai para a fila `eventos-...dlq`. Clique na fila, abra **Get messages** e veja o conteúdo que causou o erro.

### B. Ver o banco de cada serviço

Cada serviço tem o seu PostgreSQL (usuário `cinebridge`, bancos `profissionais_db`, `projetos_db`, `recomendacoes_db` e `notificacoes_db`). Sem instalar nada na máquina:

```bash
docker compose exec projetos-db psql -U cinebridge -d projetos_db -c "select id, genero, orcamento, status from projetos order by id;"
docker compose exec profissionais-db psql -U cinebridge -d profissionais_db -c "select id, nome, \"precoMedio\" from profissional order by id limit 10;"
docker compose exec recomendacoes-db psql -U cinebridge -d recomendacoes_db -c "select id, \"projetoId\", operacao, \"statusEquipe\" from recomendacao order by id desc limit 10;"
docker compose exec notificacoes-db psql -U cinebridge -d notificacoes_db -c "select id, \"tipoEvento\", canal, destinatario from notificacoes order by id desc limit 10;"
```

Cada banco também está publicado em `127.0.0.1` (5432 profissionais, 5433 projetos, 5434 recomendações, 5435 notificações), então qualquer cliente SQL (DBeaver, pgAdmin) conecta com `cinebridge` / `cinebridge`.

### C. Ver a resiliência: derrubar um serviço

```bash
docker compose stop cinebridge-profissionais
curl -i -X POST localhost:3000/ -H "Content-Type: application/json" -d @exemplos/projeto.json
```

Esperado: `503` depois de uns 10 s (o tempo limite da fila), sem a API travar. Os outros serviços continuam respondendo (`GET localhost:3002/projetos`). Suba de novo e a API volta ao normal sozinha:

```bash
docker compose start cinebridge-profissionais     # espere uns 15 s, até o /health responder
curl -i -X POST localhost:3000/ -H "Content-Type: application/json" -d @exemplos/projeto.json    # 200
```

Teste também derrubar o `cinebridge-notificacoes`: a recomendação continua funcionando e, ao subir de novo, ele consome os eventos que ficaram esperando na fila e gera as notificações atrasadas.

```bash
docker compose stop cinebridge-notificacoes
curl -s -X POST localhost:3000/ -H "Content-Type: application/json" -d @exemplos/projeto.json > /dev/null
docker compose start cinebridge-notificacoes
curl "localhost:3003/notificacoes?limite=5"       # os eventos que estavam na fila aparecem aqui
```

### D. Acompanhar os logs

```bash
docker compose logs -f cinebridge-api                 # recomendações, auditoria, publicação de eventos
docker compose logs -f cinebridge-notificacoes        # e-mails e mensagens internas enviados
docker compose logs --tail=50 cinebridge-projetos     # últimas 50 linhas de um serviço
```

Cada linha é um JSON (`"evento":"email_enviado"`, `"mensagem_interna"`, `"auditoria"`, `"auditoria_recomendacao"`, `"banco_pronto"`, `"servico_no_ar"`...), então dá para filtrar com `grep`. **(Atividade 5)** As linhas trazem também `timestamp`, `servico` e `correlationId`/`traceId`; para pesquisar todos os serviços de uma vez, use o Loki no Grafana (seção 11.3 e roteiro B da seção 13).

### E. Mudei o código de um serviço: como atualizar

```bash
docker compose up -d --build cinebridge-api           # recompila e recria só esse container
npm test                                              # (na pasta do serviço) confere antes de subir
```

Mudou o esquema do banco? Crie uma nova migration na pasta `persistencia/migration/` do serviço, importe a classe no `main.ts` e acrescente-a ao último argumento de `criarDataSource(...)` (a lista de migrations). Ela roda sozinha na próxima partida do serviço.

### F. Recomeçar do zero

```bash
docker compose down -v          # apaga containers, rede e volumes (todos os dados)
docker compose up -d --build    # recria e roda migrations e seed
```

### G. Quando algo não sobe

| Sintoma | O que olhar |
|---|---|
| `docker compose ps` mostra um serviço `unhealthy` ou reiniciando | `docker compose logs cinebridge-<serviço>`; o `/health` diz qual dependência está `down` (banco ou rabbitmq) |
| API responde `503` em `POST /` | `docker compose ps`: o `cinebridge-profissionais` precisa estar `healthy` |
| Porta em uso (`3000`, `5432`...) | há outro programa usando a porta no seu computador (por exemplo um PostgreSQL local na 5432); pare-o ou mude o mapeamento no `docker-compose.yml` |
| Erro de build `npm ci` | rede indisponível durante o build; rode `docker compose build --no-cache` com internet |
| No PowerShell o `curl` dá erro estranho | use `curl.exe` ou o Git Bash |

---

## 11. Observabilidade (Atividade 5)

### 11.1 Visão geral

Cada serviço expõe suas **métricas** em `GET /metrics`, escreve **logs JSON** no stdout e envia **spans** de rastreamento ao Jaeger. Três ferramentas guardam esses dados e o **Grafana** reúne tudo em dashboards. O `cinebridge-governanca` usa o Prometheus como fonte para tomar decisões (seção 12).

```mermaid
flowchart LR
  svc["serviços: api, profissionais,<br/>projetos, notificacoes, governanca"]
  mq{{"RabbitMQ :15692"}}
  cad["cAdvisor :8081"]
  prom[("Prometheus :9090")]
  alloy["Alloy"]
  loki[("Loki :3100")]
  jaeger[("Jaeger :16686")]
  graf["Grafana :3005"]
  gov["cinebridge-governanca"]
  svc -- "GET /metrics a cada 15 s" --> prom
  mq -- "plugin rabbitmq_prometheus" --> prom
  cad -- "CPU e memória por container" --> prom
  svc -- "stdout em JSON" --> alloy
  alloy --> loki
  svc -- "spans OTLP/HTTP :4318" --> jaeger
  prom --> graf
  loki --> graf
  jaeger --> graf
  prom -- "consultas PromQL" --> gov
```

| Pilar | Ferramenta | Como os dados chegam | Onde ver |
|---|---|---|---|
| Métricas | **Prometheus** (cada serviço usa `prom-client`) | o Prometheus coleta `GET /metrics` a cada 15 s; guarda 7 dias ou 1 GB | `http://localhost:9090` e Grafana |
| Logs | **Loki** (coletor: **Grafana Alloy**) | o Alloy lê o stdout de todos os containers do projeto pelo socket do Docker e envia ao Loki | Grafana → *Explore* → fonte *Loki* |
| Rastreamento | **Jaeger** (instrumentação **OpenTelemetry**) | cada serviço exporta spans por OTLP/HTTP para `jaeger:4318` | `http://localhost:16686` e Grafana |

As três fontes (`Prometheus`, `Loki`, `Jaeger`) já vêm cadastradas no Grafana, e cada linha de log que traz um `traceId` ganha um link direto para o trace no Jaeger.

### 11.2 Métricas

**Comuns a todos os serviços** (a rota `/metrics` em si não é contada):

| Métrica | Tipo | Rótulos | O que mede |
|---|---|---|---|
| `cinebridge_http_requisicoes_total` | contador | `metodo`, `rota`, `status` | requisições HTTP recebidas |
| `cinebridge_http_duracao_segundos` | histograma | `metodo`, `rota`, `status` | tempo de resposta por rota |
| `cinebridge_http_erros_total` | contador | `metodo`, `rota`, `status` | respostas 4xx e 5xx |
| `cinebridge_http_requisicao_bytes`, `cinebridge_http_resposta_bytes` | histograma | `rota` | tamanho dos corpos (quando há `Content-Length`) |
| `cinebridge_mensagens_total` | contador | `fila`, `resultado` | mensagens do RabbitMQ processadas (`ok` ou `erro`) |
| `cinebridge_mensagem_duracao_segundos` | histograma | `fila` | tempo de processamento de cada mensagem |
| `cinebridge_configuracao_recebida_total` | contador | `tipo` | ordens de configuração recebidas da governança |
| `nodejs_*`, `process_*` | vários | | métricas padrão do Node (memória heap, CPU do processo, event loop, GC) |

O rótulo `servico` (e `instance`) é acrescentado pelo próprio Prometheus.

**De negócio**, por serviço:

| Serviço | Métricas |
|---|---|
| `cinebridge-api` | `cinebridge_recomendacao_duracao_segundos{algoritmo,operacao}` (tempo total, inclui as consultas pelo RabbitMQ), `cinebridge_recomendacoes_total{algoritmo,operacao,resultado}`, `cinebridge_algoritmo_execucao_segundos{algoritmo}` (só o algoritmo, sem rede), `cinebridge_recomendacao_pontuacao{algoritmo}` (média das notas, 1 a 5, dos membros escolhidos), `cinebridge_recomendacao_cobertura_ratio{algoritmo}` (fração dos papéis preenchidos), `cinebridge_recomendacoes_geradas_total{status}`, `cinebridge_convites_total{resultado}`, `cinebridge_membros_substituidos_total`, `cinebridge_equipes_confirmadas_total`, `cinebridge_equipe_formacao_segundos` |
| `cinebridge-api` (cache e configuração dinâmica) | `cinebridge_cache_acertos_total`, `cinebridge_cache_erros_total`, `cinebridge_cache_entradas`, `cinebridge_config_cache_ttl_ms`, `cinebridge_config_cache_max_entradas`, `cinebridge_config_cache_ativo`, `cinebridge_config_estrategia_forcada{estrategia}` (`"nenhuma"` quando nada foi imposto), `cinebridge_config_mudancas_total{tipo}`, `cinebridge_estrategia_substituicoes_total{de,para}` |
| `cinebridge-profissionais` | `cinebridge_profissionais_total`, `cinebridge_profissionais_por_especialidade{especialidade}` |
| `cinebridge-projetos` | `cinebridge_projetos_ativos{genero}`, `cinebridge_projetos_por_status{status}`, `cinebridge_orcamento_projetos_ativos_reais`, `cinebridge_receita_potencial_reais` (comissão sobre o orçamento dos projetos em andamento) |
| `cinebridge-notificacoes` | `cinebridge_notificacoes_entregues_total{canal,tipo_evento}`, `cinebridge_notificacoes_falhas_total{canal}` |
| `cinebridge-governanca` | `cinebridge_governanca_acoes_total{regra,acao}`, `cinebridge_governanca_ciclos_total`, `cinebridge_governanca_falhas_regra_total{regra}`, `cinebridge_governanca_replicas{servico}`, `cinebridge_governanca_cpu_percentual{servico}` |

**De infraestrutura** (não são geradas pelos serviços): o job `rabbitmq` (plugin `rabbitmq_prometheus`, porta 15692, só dentro da rede) traz mensagens prontas e sem *ack*; o job `rabbitmq-filas` lê `/metrics/detailed` e traz os mesmos números **por fila**; o job `cadvisor` traz `container_cpu_usage_seconds_total` e a memória de cada container, com o rótulo `container_label_com_docker_compose_service` (o nome do serviço no compose).

**Como o Prometheus encontra os serviços:** por **DNS** (`dns_sd_configs`). O nome do serviço na rede `cinebridge-net` resolve para todos os containers com aquele alias, **inclusive as réplicas que a governança subir**, e a lista é atualizada a cada 15 s. Veja os alvos em `http://localhost:9090/targets`. Para recarregar a configuração depois de editar `prometheus.yml` ou `alertas.yml`: `docker compose kill -s HUP prometheus`.

Consultas PromQL para experimentar em `http://localhost:9090/graph` (ou no *Explore* do Grafana):

```promql
# p99 da latência HTTP, por serviço
histogram_quantile(0.99, sum by (le, servico) (rate(cinebridge_http_duracao_segundos_bucket[5m])))

# latência média das recomendações, por algoritmo
sum by (algoritmo) (rate(cinebridge_recomendacao_duracao_segundos_sum[1m])) / sum by (algoritmo) (rate(cinebridge_recomendacao_duracao_segundos_count[1m]))

# taxa de acerto do cache (a mesma consulta que a governança usa)
sum(rate(cinebridge_cache_acertos_total[2m])) / (sum(rate(cinebridge_cache_acertos_total[2m])) + sum(rate(cinebridge_cache_erros_total[2m])))

# CPU de cada serviço, em % de um núcleo
avg by (container_label_com_docker_compose_service) (rate(container_cpu_usage_seconds_total{container_label_com_docker_compose_service=~"cinebridge-.*"}[1m])) * 100
```

### 11.3 Logs estruturados

Todo serviço escreve **uma linha JSON por evento** no stdout (biblioteca `pino`), com os mesmos campos:

```json
{"nivel":"info","timestamp":"2026-12-06T14:03:11.402Z","servico":"cinebridge-api","correlationId":"4bf92f3577b34da6a3ce929d0e0e4736","traceId":"4bf92f3577b34da6a3ce929d0e0e4736","spanId":"00f067aa0ba902b7","evento":"auditoria","tipoEvento":"Recomendação de Equipe","statusEquipe":"formada","mensagem":"auditoria"}
```

| Campo | Significado |
|---|---|
| `nivel` | `info`, `warn` ou `error` (o nível mínimo vem de `LOG_LEVEL`, padrão `info`) |
| `timestamp` | horário em ISO 8601 |
| `servico` | nome do serviço (`SERVICE_NAME`) |
| `correlationId`, `traceId`, `spanId` | o `correlationId` é o próprio **trace id** da requisição ou mensagem em andamento, o mesmo que aparece no Jaeger; só existe dentro de um span |
| `evento`, `mensagem` | nome do fato (por exemplo `servico_no_ar`, `auditoria`, `auditoria_recomendacao`, `configuracao_alterada`, `auditoria_governanca`) e a mesma informação como texto |
| demais campos | metadados do evento |

Como o `correlationId` é o trace id e o trace atravessa as filas, **uma recomendação deixa o mesmo identificador nos logs da API, dos profissionais, dos projetos e das notificações**.

**Caminho dos logs:** stdout do container → **Alloy** (descobre os containers do projeto `cinebridge` pelo socket do Docker, dá a cada linha os rótulos `servico`, `container` e `nivel`) → **Loki**. Só `servico`, `container` e `nivel` viram rótulos (baixa cardinalidade); `traceId` e os demais campos ficam dentro da linha e são lidos com `| json`. Consultas em Grafana → *Explore* → *Loki*:

```logql
{servico="cinebridge-api"} | json
{nivel="error"}
{servico=~"cinebridge-.*"} |= "configuracao_alterada"
{servico=~"cinebridge-.*"} | json | traceId="<cole aqui o trace id>"
```

**Retenção:** o Loki guarda 168 h (7 dias) por padrão e a governança pode reduzir esse período se o volume crescer (seção 12.2, regra 4). Além disso, o `docker-compose.yml` limita o arquivo de log de cada container (`json-file`, até 3 arquivos de 10 MB).

### 11.4 Rastreamento distribuído

Todo serviço liga o **OpenTelemetry** antes de qualquer outro import (`observabilidade/tracing-init.ts`). A instrumentação HTTP cria os spans de entrada e saída, e o código acrescenta spans para o RabbitMQ: `<fila> publish` (quem publica), `<fila> rpc` (a chamada RPC inteira, do lado de quem pergunta) e `<fila> process` (quem consome). O `traceparent` viaja nos **cabeçalhos da mensagem AMQP**, então o trace continua do outro lado da fila. As rotas `/metrics`, `/health` e `/saude` não geram spans.

Para ver um trace: faça um `POST /` (exemplo 1 da seção 6.2), abra `http://localhost:16686`, escolha o serviço `cinebridge-api` e clique em *Find Traces*. Um único trace mostra o pedido entrando na API, as consultas RPC e os serviços `cinebridge-profissionais` e `cinebridge-projetos` respondendo.

| Variável (em `cinebridge-<serviço>/.env`) | Efeito |
|---|---|
| `OTEL_TRACES_ENABLED` | `false` desliga o envio de traces |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | para onde vão os spans (padrão `http://jaeger:4318`) |
| `OTEL_AMOSTRAGEM` | fração dos traces gravados (1 = todos). A governança altera isso em tempo de execução (regra 4) |

O Jaeger grava em disco (armazenamento Badger, volume `jaeger-data`) e **expira os traces com mais de 72 h**.

### 11.5 Dashboards do Grafana

Abra `http://localhost:3005` (usuário `admin`, senha `cinebridge`). Os três dashboards ficam na pasta *Cinebridge*, atualizam a cada 10 s e vêm provisionados (nada a importar). O inicial é o *Saúde Operacional*. Com o sistema parado e sem tráfego os painéis ficam vazios: gere carga com `node scripts/carga.mjs` (seção 3).

| Dashboard | Para quê | Painéis principais |
|---|---|---|
| **Saúde Operacional** | operação: o sistema está bem? Cores: verde saudável, amarelo atenção, vermelho crítico | serviços no ar, taxa de erros 5xx, latência p99 do pior serviço, CPU do container mais carregado, mensagens na fila e sem *ack*; latência p50/p90/p99 por serviço; erros e requisições por segundo; mensagens do RabbitMQ por segundo; CPU, memória e heap do Node por container; mensagens prontas e sem *ack* por fila; logs de nível `error` (Loki) |
| **Inteligência de Negócio** | negócio: demanda, conversão e receita | recomendações no período e por hora, taxa de aceitação de convites, tempo médio de formação de equipe, equipes confirmadas, receita potencial; convites aceitos × recusados; projetos ativos por gênero e por status; receita ao longo do tempo; profissionais cadastrados e por especialidade; taxa de entrega por canal; nota média e cobertura das equipes por algoritmo |
| **Evolução Dinâmica** | o que a governança decidiu e qual foi o efeito | estratégia imposta (linha do tempo), ações da governança, réplicas extras, pedidos com estratégia trocada; latência e nota média por algoritmo; taxa de acerto e configuração do cache; CPU, instâncias e latência por serviço (o escalonamento); tabela e log das decisões (trilha de auditoria). As linhas verticais dos gráficos marcam cada decisão |

Os arquivos em `observabilidade/grafana/dashboards/*.json` são **gerados** por `observabilidade/grafana/gerar_dashboards.py`. Para mudar um painel de forma permanente, edite o script e rode `python3 observabilidade/grafana/gerar_dashboards.py`; o Grafana lê os arquivos por provisionamento.

### 11.6 Alertas

As regras estão em `observabilidade/prometheus/alertas.yml`. Veja o estado delas em `http://localhost:9090/alerts` (inativo, pendente ou disparado). Os limiares espelham os painéis do Grafana.

| Alerta | Condição | Por quanto tempo | Severidade |
|---|---|---|---|
| `ServicoForaDoAr` | `up == 0` para um serviço `cinebridge-*` | 1 min | crítica |
| `LatenciaP99Alta` | p99 da latência HTTP acima de 2 s | 5 min | aviso |
| `TaxaDeErrosAlta` | mais de 5% das requisições com status 5xx | 5 min | aviso |
| `FilaRabbitMQAcumulando` | mais de 100 mensagens prontas aguardando | 5 min | aviso |
| `CPUAlta` | CPU acima de 70% (a governança tenta escalar) | 10 min | aviso |

> Não há Alertmanager: os alertas aparecem no Prometheus, mas **nenhuma notificação é enviada** (e-mail, chat etc.). Veja a seção 14.

---

## 12. Governança autônoma (Atividade 5)

### 12.1 O que é e como funciona

O `cinebridge-governanca` (porta 3004) é um serviço que **observa o sistema e age sozinho**. A cada `INTERVALO_MS` (padrão 15 s) o **motor** avalia quatro regras. Cada regra consulta o Prometheus (ou a API do Docker), decide, executa a ação e **registra a decisão na auditoria**. Se uma regra falha (Prometheus fora do ar, Docker indisponível), as outras continuam: o erro vira o log `regra_falhou` e a métrica `cinebridge_governanca_falhas_regra_total`.

```mermaid
flowchart LR
  prom[("Prometheus")]
  docker["API do Docker"]
  motor["motor + 4 regras"]
  mq{{"exchange cinebridge.configuracao"}}
  api["instâncias da cinebridge-api"]
  outros["instâncias dos demais serviços"]
  overrides[("overrides.yaml do Loki")]
  aud["auditoria"]
  prom -- "consulta PromQL" --> motor
  docker -- "réplicas e tamanho dos volumes" --> motor
  motor -- "cria e remove réplicas" --> docker
  motor -- "ordem de configuração" --> mq
  mq --> api
  mq --> outros
  motor -- "retenção do Loki" --> overrides
  motor --> aud
```

As ordens que **mudam a configuração** de serviços viajam pelo RabbitMQ (seção 12.3). As que **criam ou removem containers** usam a API do Docker pelo socket. A retenção dos logs é uma mudança de arquivo lida pelo Loki.

### 12.2 As quatro regras

Os valores abaixo são os padrões do `cinebridge-governanca/.env`.

| Regra | Condição (o que ela mede) | Ação | Volta ao normal |
|---|---|---|---|
| **1. `estrategia`**: troca de estratégia | latência média das recomendações **acima de 2 s por mais de 5 min** (`LATENCIA_LIMITE_S`, `LATENCIA_JANELA_MS`), sem contar a estratégia rápida | manda a API usar `regrasdeorcamento` (`ESTRATEGIA_RAPIDA`) para todos os pedidos | depois de 10 min (`ESTRATEGIA_RETENCAO_MS`) libera a estratégia e volta ao recomendador principal para **reavaliar**; se ainda estiver lento, troca de novo |
| **2. `cache`**: ajuste do cache | taxa de acerto do cache (janela de 2 min) | **abaixo de 30%**: dobra a expiração e o tamanho (tetos de 30 min e 5000 entradas). **Acima de 80%**: reduz a expiração à metade (mínimo de 5 s), para não servir dado velho. Entre 30% e 80%: nada | intervalo mínimo de 5 min entre ajustes (`CACHE_ESFRIAMENTO_MS`) |
| **3. `escalonamento`**: réplicas | CPU média de um serviço (em % de um núcleo, janela de 1 min, medida pelo cAdvisor) **acima de 70% por mais de 10 min** (`CPU_ALTA`, `CPU_JANELA_ALTA_MS`) | sobe uma **réplica** do serviço, até `MAX_REPLICAS` contando o original (3 = no máximo 2 extras) | **abaixo de 30% por mais de 5 min** (`CPU_BAIXA`, `CPU_JANELA_BAIXA_MS`): encerra a réplica extra mais recente |
| **4. `retencao`**: logs e traces | a cada 60 s (`RETENCAO_CADENCIA_MS`), tamanho dos volumes `loki-data` e `jaeger-data` (limite de 500 MB cada: `LIMITE_LOKI_MB`, `LIMITE_JAEGER_MB`) | **Loki acima do limite**: reduz a retenção pela metade (168 h → 84 h → ... até 24 h). **Jaeger acima do limite**: reduz pela metade a amostragem de traces de **todos** os serviços (mínimo de 5%) | **abaixo da metade do limite**: a retenção do Loki dobra de volta até 168 h e a amostragem dobra de volta até 100% |

Detalhes que ajudam a entender o comportamento:

- **Regra 1.** A latência é a média de `cinebridge_recomendacao_duracao_segundos` **excluindo** `regrasdeorcamento`, que é o destino da troca. A condição precisa valer **continuamente**: uma melhora no meio da janela zera a contagem. Com a estratégia imposta, o nome da estratégia do pedido é trocado e os `parametros` específicos do algoritmo original são descartados (`decoradores` e `cache` continuam valendo). Sem tráfego (sem dados) a regra não faz nada.
- **Regra 2.** A API aplica os próprios limites de segurança, qualquer que seja a ordem: expiração entre 1 s e 1 h e entre 10 e 100.000 entradas.
- **Regra 3.** A réplica é criada pela API do Docker a partir do container original: mesma imagem, mesmas variáveis e mesma rede, com o **nome do serviço como alias** (por isso o DNS do Prometheus a encontra) e o rótulo `cinebridge.replica=true`. Ela **não publica porta no host** (a porta já pertence ao original) e só é alcançada pela rede. Os serviços escaláveis são `cinebridge-api`, `cinebridge-profissionais`, `cinebridge-projetos` e `cinebridge-notificacoes` (`SERVICOS_ESCALAVEIS`). Os bancos, o RabbitMQ e a pilha de observabilidade não são escalados.
- **Regra 4.** No Loki, a governança grava o arquivo `overrides.yaml` (volume `loki-overrides`) e o Loki o relê sozinho a cada 10 s; o *compactor* apaga o excedente. A rotação dos arquivos de log do próprio Docker é feita no `docker-compose.yml`, não pela governança.

### 12.3 Como as ordens chegam aos serviços (configuração dinâmica)

A governança publica no exchange **fanout** `cinebridge.configuracao`. Cada instância de cada serviço cria **a sua própria fila exclusiva** (`configuracao.<servico>.<id>`) ligada a ele, então uma ordem chega a **todas as réplicas em execução**. Os três tipos de mensagem:

```json
{ "tipo": "estrategia", "estrategia": "regrasdeorcamento", "motivo": "...", "origem": "cinebridge-governanca", "emitidoEm": "..." }
{ "tipo": "cache", "ttlMs": 120000, "maxEntradas": 1000, "ativo": true }
{ "tipo": "amostragem", "razao": 0.5 }
```

| Tipo | Quem aplica | Efeito |
|---|---|---|
| `estrategia` | `cinebridge-api` | impõe a estratégia a todos os pedidos; `"estrategia": null` **libera** (volta ao que o pedido informar). Nome desconhecido é recusado (log `configuracao_recusada`) |
| `cache` | `cinebridge-api` | ajusta expiração (`ttlMs`), tamanho (`maxEntradas`) e liga/desliga (`ativo`), dentro dos limites da seção 12.2 |
| `amostragem` | **todos** os serviços | muda a fração de traces gravados (0 a 1); um serviço respeita a decisão do serviço que originou o trace |

Toda mudança aplicada gera o log `configuracao_alterada` (com os valores de antes e depois, o `motivo` e a `origem`), incrementa `cinebridge_config_mudancas_total` e atualiza as métricas `cinebridge_config_*`. Isso permite **ver o efeito no dashboard *Evolução Dinâmica***. Qualquer pessoa pode publicar uma ordem à mão no painel do RabbitMQ (*Exchanges* → `cinebridge.configuracao` → *Publish message*) ou pela API HTTP dele; veja o roteiro C da seção 13.

### 12.4 Trilha de auditoria

Cada decisão é registrada em quatro lugares: **memória** (as últimas 200, consultáveis por HTTP), **log JSON** (`auditoria_governanca`, que vai para o Loki), **métrica** (`cinebridge_governanca_acoes_total{regra,acao}`) e o **arquivo** `/var/lib/governanca/auditoria.jsonl` (volume `governanca-auditoria`, sobrevive a reinicializações).

```bash
curl "http://localhost:3004/auditoria?limite=10"     # as 10 decisões mais recentes (1 a 200, padrão 50), da mais nova para a mais antiga
curl http://localhost:3004/estado                     # a visão atual da governança
```

Cada registro de auditoria:

```json
{
  "em": "2026-12-06T15:20:41.000Z",
  "regra": "cache",
  "acao": "ajustar_cache",
  "motivo": "taxa de acerto do cache em 12% (abaixo de 30%): aumentando expiração e tamanho",
  "detalhes": { "taxaAcerto": 0.12, "antes": { "ttlMs": 60000, "maxEntradas": 500 }, "depois": { "ttlMs": 120000, "maxEntradas": 1000 } },
  "simulado": false
}
```

| `regra` | `acao` possíveis |
|---|---|
| `estrategia` | `trocar_estrategia`, `liberar_estrategia` |
| `cache` | `ajustar_cache` |
| `escalonamento` | `subir_replica`, `remover_replica` |
| `retencao` | `ajustar_retencao_logs`, `ajustar_amostragem_traces` |

`GET /estado` devolve `simulacao`, o `cache` (`ttlMs`, `maxEntradas`) e a `retencao` (`retencaoLokiHoras`, `amostragem`) **como a governança os enxerga**, e a lista de `regras`. A estratégia imposta não aparece ali: veja `cinebridge_config_estrategia_forcada` em `GET http://localhost:3000/metrics` ou as decisões em `/auditoria`.

### 12.5 Ensaiar e ajustar

- **Modo simulação:** com `GOVERNANCA_SIMULACAO=true` (no `cinebridge-governanca/.env`) as regras decidem e gravam na auditoria com `"simulado": true`, mas **nada é publicado, criado nem alterado**. É o jeito seguro de ensaiar os limiares.
- **Mudar limiares:** edite `cinebridge-governanca/.env` e recrie o container: `docker compose up -d --force-recreate cinebridge-governanca`. As janelas padrão (5 e 10 min) são longas para uma demonstração; o roteiro D da seção 13 mostra valores menores.

### 12.6 Segurança

Para criar e remover réplicas e medir volumes, a governança **precisa do socket do Docker** (`/var/run/docker.sock`) e por isso roda como **root** (`user: root` no compose). Quem controla esse socket controla o Docker da máquina. As mitigações do projeto: só esse serviço de aplicação recebe o acesso, a porta 3004 é publicada **apenas em `127.0.0.1`**, e a API dele só tem rotas `GET` (nenhuma rota dispara uma ação). O Alloy monta o socket **somente leitura** e o cAdvisor roda `privileged`. Veja também a seção 14.

---

## 13. Tutoriais operacionais (Atividade 5)

Todos pressupõem o sistema no ar (`docker compose up -d --build`). Os de Docker e `curl` valem no Ubuntu e no Git Bash; no PowerShell use `curl.exe` e, para JSON entre aspas, prefira o Git Bash.

### A. Ver os dashboards com dados

```bash
node scripts/carga.mjs 120 5
```

O script manda, durante 120 s, 5 ciclos por segundo (os dois argumentos são opcionais). Ele alterna os quatro tipos de projeto e as estratégias, **repete ids de projeto** (para o cache esquentar), a cada 5ª requisição usa um id novo (erro de cache) e responde convites de equipes inteiras, recusando um membro de vez em quando. No fim imprime `Concluído: ok=... erros=... convites=...`.

Enquanto roda, abra `http://localhost:3005` (`admin` / `cinebridge`) e veja os três dashboards (seção 11.5). Confira também `http://localhost:9090/targets`: todos os alvos devem estar `UP`.

### B. Seguir um pedido de ponta a ponta (trace e logs)

1. Envie o exemplo 1 da seção 6.2 (`POST http://localhost:3000/`).
2. Abra o Jaeger (`http://localhost:16686`), escolha o serviço `cinebridge-api`, clique em *Find Traces* e abra o trace mais recente. Os spans mostram a API, as chamadas RPC pelas filas e os serviços que responderam.
3. Copie o **trace id** (aparece no topo do trace).
4. No Grafana, *Explore* → fonte *Loki* e consulte `{servico=~"cinebridge-.*"} | json | traceId="<trace id>"`: aparecem os logs de **todos os serviços** que participaram daquele pedido.

O caminho inverso também funciona: em qualquer linha de log que tenha `traceId`, o Grafana mostra um link para o trace no Jaeger.

### C. Mudar o comportamento em tempo de execução (sem esperar a governança)

A governança só age depois de minutos de condição contínua. Para ver o efeito já, publique você mesmo uma ordem no exchange de configuração (é o que o `e2e.mjs` faz):

```bash
# 1) impõe a estratégia regrasdeorcamento a todos os pedidos
curl -s -u guest:guest -X POST http://localhost:15672/api/exchanges/%2F/cinebridge.configuracao/publish \
  -H "content-type: application/json" \
  -d '{"properties":{},"routing_key":"","payload":"{\"tipo\":\"estrategia\",\"estrategia\":\"regrasdeorcamento\",\"motivo\":\"teste manual\"}","payload_encoding":"string"}'
# resposta esperada: {"routed":true}

# 2) a API aplicou?
curl -s http://localhost:3000/metrics | grep cinebridge_config_estrategia_forcada
```

Esperado: `cinebridge_config_estrategia_forcada{estrategia="regrasdeorcamento"} 1`. Agora envie o exemplo 1 da seção 6.2 (que pede `similiaridadecosseno`): a resposta é `200`, mas a métrica `cinebridge_recomendacoes_total{algoritmo="regrasdeorcamento",operacao="recomendacao",resultado="ok"}` mostra que **quem atendeu foi a estratégia rápida**, e a equipe pode ser a do exemplo 3, não a do exemplo 1. Para liberar:

```bash
curl -s -u guest:guest -X POST http://localhost:15672/api/exchanges/%2F/cinebridge.configuracao/publish \
  -H "content-type: application/json" \
  -d '{"properties":{},"routing_key":"","payload":"{\"tipo\":\"estrategia\",\"estrategia\":null,\"motivo\":\"liberar\"}","payload_encoding":"string"}'
```

A métrica volta a `cinebridge_config_estrategia_forcada{estrategia="nenhuma"} 1`. O mesmo vale para o cache: troque o `payload` por `{\"tipo\":\"cache\",\"ttlMs\":120000,\"maxEntradas\":1000}` e confira `cinebridge_config_cache_ttl_ms`. A mudança também fica registrada no Loki: `{servico="cinebridge-api"} |= "configuracao_alterada"`.

> Ordens publicadas à mão **não passam pela auditoria da governança** (ela só audita as próprias decisões); o rastro delas é o log `configuracao_alterada` de cada serviço.

### D. Ver a governança decidir sozinha (com limiares baixos)

Com os valores padrão as regras esperam 5 a 10 minutos. Para uma demonstração, **ensaie primeiro em simulação** e depois baixe os limiares.

1. Em `cinebridge-governanca/.env`, ajuste (guarde os valores originais para restaurar):

```bash
GOVERNANCA_SIMULACAO=true        # ensaio: decide e audita, mas não executa (depois, volte para false)
INTERVALO_MS=5000
LATENCIA_LIMITE_S=0.001          # qualquer latência passa do limite
LATENCIA_JANELA_MS=30000         # 30 s em vez de 5 min
ESTRATEGIA_RETENCAO_MS=60000
CACHE_ESFRIAMENTO_MS=30000
CPU_ALTA=5
CPU_JANELA_ALTA_MS=30000
```

2. Recrie a governança e gere carga:

```bash
docker compose up -d --force-recreate cinebridge-governanca
node scripts/carga.mjs 180 8
curl "http://localhost:3004/auditoria?limite=20"
```

3. Você deve ver decisões com `"simulado": true` (troca de estratégia, ajuste do cache, subir réplica), cada uma com o `motivo`. Depois de conferir, ponha `GOVERNANCA_SIMULACAO=false`, recrie o container e repita: agora a API passa a atender com `regrasdeorcamento`, o cache é reconfigurado e, para a regra 3, aparece uma réplica:

```bash
docker ps --filter label=cinebridge.replica=true      # réplicas criadas pela governança
```

No Prometheus (`/targets`) o serviço escalado passa a ter **mais de uma instância**, e no dashboard *Evolução Dinâmica* os painéis *Instâncias por serviço* e *Estratégia imposta pela governança* mostram o efeito. Quando a CPU ficar abaixo de `CPU_BAIXA` pelo tempo da janela, a réplica extra é removida (ação `remover_replica`).

4. **Restaure** o `.env` original e recrie o container: `docker compose up -d --force-recreate cinebridge-governanca`.

Para ver a regra 4: com `LIMITE_LOKI_MB=1`, a retenção do Loki cai pela metade a cada minuto até 24 h (`RETENCAO_CADENCIA_MS`). Confira o arquivo que a governança escreve:

```bash
docker compose exec cinebridge-governanca cat /loki-overrides/overrides.yaml
curl http://localhost:3004/estado
```

### E. Ver os alertas dispararem

```bash
docker compose stop cinebridge-governanca
```

Depois de pouco mais de 1 min, `ServicoForaDoAr` passa de *Pending* para *Firing* em `http://localhost:9090/alerts` e o painel *Serviços no ar* do *Saúde Operacional* cai. Suba de novo com `docker compose start cinebridge-governanca`.

Outro exemplo: pare o `cinebridge-notificacoes` (`docker compose stop cinebridge-notificacoes`) e gere carga. As filas de evento acumulam mensagens (veja o painel *Mensagens prontas por fila*); mantidas acima de 100 por 5 min, `FilaRabbitMQAcumulando` dispara. Ao subir o serviço de novo ele consome o que estava esperando.

### F. Quando algo não aparece (Atividade 5)

| Sintoma | O que olhar |
|---|---|
| Grafana sem dados nos painéis | gere tráfego (`node scripts/carga.mjs`) e confira `http://localhost:9090/targets`: algum alvo `DOWN`? |
| Painéis de CPU vazios | no Prometheus, consulte `container_cpu_usage_seconds_total`: se não houver série, olhe `docker compose logs cadvisor` e `http://localhost:8081` |
| Sem logs no Loki | `docker compose logs alloy`; o Alloy precisa do socket do Docker e só lê containers do projeto `cinebridge` |
| Jaeger sem traces | `OTEL_TRACES_ENABLED` e `OTEL_AMOSTRAGEM` no `.env` do serviço; a governança pode ter reduzido a amostragem (`GET :3004/estado`, campo `retencao.amostragem`) |
| A governança não age | `GET :3004/auditoria` e `docker compose logs cinebridge-governanca` (procure `regra_falhou`); confira se `GOVERNANCA_SIMULACAO` está `true` e se o Prometheus está saudável (`docker compose ps`) |
| Réplica não sobe | `regra_falhou` nos logs da governança costuma trazer o erro da API do Docker; confira o mapeamento do socket no `docker-compose.yml` |
| `loki-init` em `Exited (0)` | normal: ele só cria o arquivo de configuração dinâmica do Loki e termina |
| Porta em uso (`3004`, `3005`, `9090`, `16686`, `3100`, `8081`...) | outro programa usa a porta; pare-o ou mude o mapeamento no `docker-compose.yml` |
| Mudei um dashboard na tela e ele voltou | os dashboards vêm de arquivos; edite `observabilidade/grafana/gerar_dashboards.py` e gere de novo (seção 11.5) |

### G. Recomeçar do zero

`docker compose down -v` apaga, além dos bancos, o histórico de métricas, logs, traces, dashboards editados na tela e a auditoria da governança (volumes `prometheus-data`, `loki-data`, `jaeger-data`, `grafana-data`, `governanca-auditoria`). Depois, `docker compose up -d --build` recria tudo. Réplicas criadas pela governança têm os rótulos do projeto; se alguma sobrar, confira com `docker ps -a --filter label=cinebridge.replica=true` e remova com `docker rm -f <nome>`.

---

## 14. Limitações conhecidas desta entrega

**Herdadas das Atividades anteriores**

- **Eventos não são transacionais:** o evento é publicado depois de gravar no banco. Se o RabbitMQ cair nesse intervalo, o evento se perde (fica registrado no log). O padrão *transactional outbox* resolveria; ficou fora do escopo.
- O cache do `CacheDecorator` é em memória do processo (some ao reiniciar a API).
- **Credenciais de desenvolvimento** (`guest/guest`, `cinebridge/cinebridge` e, no Grafana, `admin/cinebridge`) estão nos `.env`/`env/*.env`: troque antes de uma implantação real.
- No serviço em execução, **Adapter, Composite e Prototype não estão ligados ao fluxo** (herança das atividades anteriores): o `main.ts` da API não chama `configurarAdaptadores`, nenhum `PacoteServico` é montado a partir do JSON e `RegistroPrototipos` só é usado pelos testes. O que roda em toda requisição é Strategy, Abstract Factory/Factory Method, Template Method, Observer e, quando pedido em `parametros.decoradores` (ou, desde a Atividade 5, por padrão para o cache), o Decorator. Os profissionais vêm do `cinebridge-profissionais` pela fila, não de um `AdaptadorProfissional`.
- A API HTTP não expõe o Composite nem a escolha de adaptadores; só o Decorator é acionável pelo JSON.
- Os sistemas externos (S3, Stripe, LinkedIn...) são **simulados**; não há chamadas reais de rede.

**Da Atividade 5 (observabilidade e governança)**

- **Alertas sem notificação:** não há Alertmanager. As regras de `alertas.yml` aparecem em `http://localhost:9090/alerts`, mas ninguém é avisado por e-mail ou chat.
- **As ordens de configuração não são persistentes.** A governança as publica como mensagens não persistentes, e cada instância só recebe o que for publicado **depois** que sua fila é criada. Consequências: uma **réplica** nova nasce com a configuração do `.env`, e não com a estratégia ou o cache impostos naquele momento; e uma instância reiniciada volta ao `.env`.
- **A governança guarda o seu estado só em memória.** Se ela for reiniciada enquanto uma estratégia está imposta, nada mais libera essa estratégia (a API a mantém até outra ordem ou até reiniciar); o TTL e o tamanho do cache que ela acredita estarem em vigor também voltam aos valores iniciais, podendo divergir do que a API aplica. A trilha de auditoria **em arquivo** sobrevive, mas a memória (`GET /auditoria`) recomeça vazia.
- **A governança é um ponto de controle sensível:** roda como root com o socket do Docker (seção 12.6). Seus endpoints não têm autenticação (estão publicados só em `127.0.0.1`), assim como o Prometheus, o Loki, o Jaeger e o cAdvisor; o Grafana tem a senha de desenvolvimento.
- **Escalonamento simples:** a réplica é um container criado diretamente pela API do Docker (não por `docker compose up --scale`), sem porta no host (herda o health check do container original). Só a CPU e só os quatro serviços de negócio entram na regra; não há escalonamento de banco ou de RabbitMQ.
- **Janelas longas por padrão** (5 e 10 min): em uso curto, como numa demonstração, as regras 1 e 3 podem nunca disparar; ajuste os limiares (seção 13, roteiro D).
- **As métricas de negócio dependem de tráfego:** sem requisições, painéis de latência e de acerto de cache ficam vazios e as regras 1 e 2 não fazem nada (sem dados).
- **O histórico de métricas e logs é local e limitado:** o Prometheus guarda 7 dias ou 1 GB, o Loki 7 dias (menos se a governança reduzir) e o Jaeger 72 h, tudo em volumes do próprio Docker, sem cópia de segurança.
- **A amostragem de traces vale por serviço de origem:** um serviço que recebe uma requisição já amostrada por outro respeita a decisão dele; a taxa só afeta traces que **começam** naquele serviço.

---

# Apêndice A. Base herdada das Atividades 1 a 3

Esta parte descreve o que o `cinebridge-api` já tinha antes da Atividade 4. Serve de consulta; nada aqui foi alterado ou criado na Atividade 4, exceto o fato de o código ter passado a morar em `cinebridge-api/`. Na Atividade 5 o comportamento dos padrões continua o mesmo, com duas ligações novas: o `CacheDecorator` lê a configuração dinâmica (A.3) e o `StrategyFactory` passou a aplicar o cache por padrão e a respeitar a estratégia imposta pela governança. Onde o texto cita `src/...`, leia `AV5/cinebridge-api/src/...`.

## A.1 Caminho de uma requisição e padrões base

```
POST /  ──► Controller ──► ServiceRecomendacao ──► SistemaRecomendacao ──► OrquestradorEquipe
            (valida o       (busca profissionais,    (fachada: escolhe a      (Template Method:
             corpo, monta    com cache e retry)       fábrica, orquestra,       validar → filtrar →
             o Projeto)                               notifica)                 recomendar → normalizar
                                                                                → pós-processar)
```

Entre o controller e o orquestrador, a estratégia escolhida pode vir embrulhada em decorators (A.3), e o `SistemaRecomendacao` acessa sistemas externos pelos adaptadores (A.2).

| Padrão | Onde | O que faz |
|---|---|---|
| **Strategy** | `src/Strategy/*` | Três algoritmos de recomendação trocáveis pelo nome (`similiaridadecosseno`, `filtragemcolaborativa`, `regrasdeorcamento`), criados por `StrategyFactory` com parâmetros. |
| **Template Method** | `Equipe/Modelo/OrquestradorEquipe.ts` | `orquestrar()` fixa o esqueleto `validar → filtrar disponíveis → recomendar → normalizar → pós-processar`. O construtor bloqueia sobrescrever `orquestrar()`. |
| **Observer** | `src/Observer/*` | `NotificadorEmail`, `NotificadorInterno`, `AuditoriaRecomendacao` e `PublicadorEventos` (barramento) recebem cada `EventoRecomendacao`. (Atividade 5: o `ObservadorMetricas` também recebe os eventos e os transforma em métricas.) |
| **Visitor** | `src/Visitor/*` | `ValidadorConscistencia`, `CalculadorCompatibilidade` e `GeradorRelatorio` percorrem `Projeto` e `Profissional` via `aceitar(visitante)`. |
| **Facade** | `SistemaRecomendacao` | Ponto único: recomendar, substituir membro, responder convite. |
| **Prototype** | `Projetos/Modelo/*` | `Projeto.clonar()` com cópia profunda; `RegistroPrototipos` guarda modelos e entrega clones com ajustes. |
| **Factory Method / Abstract Factory** | `src/Fabricas/*` | `FabricaProjeto` cria, por tipo (documentário, animação, publicitário e ficção), a família: projeto, validador, recomendador e notificador. `RegistroFabricas` é uma tabela `tipo → fábrica`, sem `if`/`switch`. |

O que cada tipo faz de diferente:

| Tipo | Papéis essenciais (validador) | Competências priorizadas (recomendador) | Notificador avisa |
|---|---|---|---|
| Documentário | `DIRETOR`, `EDITOR` | Roteirista: Roteiro 4; Editor: Edição 4 | produção, para agendar entrevistas |
| Animação | `DIRETOR`, `EFEITOS_VISUAIS` | Efeitos visuais: Animação 3D 4 e Efeitos Visuais 4; Diretor: Animação 3D 3 | estúdio, para reservar renderização |
| Publicitário | `DIRETOR`, `DIRETOR_FOTOGRAFIA` | Fotografia: Fotografia 4; Diretor: Produção 3 | agência, para aprovação do cliente |
| Ficção | (só as regras gerais) | nenhuma | pré-produção |

Se a equipe passa nas regras gerais mas falha nas do tipo, o status vira `inconsistente`.

## A.2 Adapter: falar com sistemas externos por um contrato único

```
                    SistemaRecomendacao
        (só conhece as 3 interfaces, nunca o provedor)
              │ utiliza        │ utiliza         │ utiliza
              ▼                ▼                 ▼
   AdaptadorArmazenamento  AdaptadorPagamento  AdaptadorProfissional   ◄── contrato padronizado
     ▲      ▲      ▲         ▲      ▲      ▲      ▲        ▲
    S3  GoogleCloud Local  Stripe PagSeguro PayPal LinkedIn Interno    ◄── adaptadores
     │      │      │         │      │      │      │        │ adapta
     ▼      ▼      ▼         ▼      ▼      ▼      ▼        ▼
 Simulador… (SistemaArmazenamentoExterno) · Simulador… (GatewayPagamento) · Simulador… (ApiProfissionalExterna)
```

Cada adaptador **traduz** as chamadas padronizadas para as chamadas e formatos do sistema externo, e as respostas de volta. Há 3 adaptadores por interface (S3, GoogleCloud, Local; Stripe, PagSeguro, PayPal; LinkedIn, Interno), em `src/adapter/armazenamento/`, `pagamento/` e `profissional/`, cada pasta com seus `simuladores/`.

| Interface | Métodos | Provedores | O que o adaptador traduz |
|---|---|---|---|
| `AdaptadorArmazenamento` | `salvarArquivo(conteudo, metadados)`, `recuperarArquivo(id)`, `listarArquivos(prefixo)` | `AdaptadorS3`, `AdaptadorGoogleCloud`, `AdaptadorLocal` | `metadados {pasta, nome}` viram o caminho/chave do provedor (S3 usa `s3://bucket/...`, Local grava em disco). O `id` devolvido é o caminho lógico, ex.: `projetos/7/roteiro.pdf`. |
| `AdaptadorPagamento` | `efetuarPagamento(valor, origem, destino)`, `cancelarPagamento(id)`, `verificarPagamento(id)` | `AdaptadorStripe`, `AdaptadorPagSeguro`, `AdaptadorPayPal` | Valor em reais → centavos (Stripe). Status do provedor (`succeeded`, `PAGO`, `COMPLETED`...) → status único: `APROVADO`, `CANCELADO`, `RECUSADO`, `PENDENTE` ou `DESCONHECIDO`. |
| `AdaptadorProfissional` | `listarProfissionais(criterios)`, `detalharProfissional(id)`, `registrarAvaliacao(id, avaliacao)` | `AdaptadorLinkedIn`, `AdaptadorInterno` | Registro bruto de cada fonte (`fullName`/`skills`/`hourlyRate` no LinkedIn; `nome`/`competencias{}`/`preco` no interno) → objeto `Profissional` do domínio. A avaliação aceita um objeto `Avaliacao` ou a nota (1 a 5). |

Os **simuladores** imitam APIs reais sem rede nem credenciais: guardam dados em memória (o Local, em disco), cada um com o vocabulário do seu provedor. Os adaptadores de pagamento e de profissionais compartilham uma classe base (`BaseAdaptadorPagamento`, `BaseAdaptadorProfissional`) que concentra validação e fluxo; cada adaptador só informa a tradução.

**Como o sistema usa:**

```ts
const sistema = new SistemaRecomendacao()
sistema.definirEstrategia(new SimiliaridadeCosseno())

// armazenamento, pagamento, profissional (qualquer um pode ser omitido com undefined)
sistema.configurarAdaptadores(new AdaptadorS3(), new AdaptadorStripe(), new AdaptadorLinkedIn())

sistema.executarRecomendacao(projeto)               // profissionais vêm da fonte configurada
sistema.salvarMidia(projeto, "roteiro.pdf", buffer) // "projetos/<id>/roteiro.pdf"
sistema.listarMidias(projeto); sistema.recuperarMidia(id)
sistema.pagarEquipe(projeto, equipe, "produtor")    // paga o preço médio de cada membro

// Trocar de provedor, sem mudar mais nada:
sistema.configurarAdaptadores(new AdaptadorGoogleCloud(), new AdaptadorPagSeguro(), new AdaptadorInterno())
```

Chamar um método sem ter configurado o adaptador lança `ErroServicoIndisponivel` (HTTP 503) com uma mensagem clara. Adapter **não tem rota HTTP**: é usado por código e exercitado pelos testes (A.5).

## A.3 Decorator: cache, auditoria e compressão empilháveis

```
chamada ──► [ Compressão ] ──► [ Auditoria ] ──► [ Cache ] ──► RecomendadorBase ──► estratégia escolhida
            (por fora)                           (por dentro)
            pilha ["cache","auditoria","compressao"]: o 1º da lista fica mais perto da base
```

Todos implementam `RecomendacaoStrategy` (a interface **não mudou**) e recebem outra `RecomendacaoStrategy` no construtor. Por isso o `SistemaRecomendacao` e o orquestrador **não sabem** se estão falando com a estratégia pura ou com uma pilha.

| Classe | O que faz | Detalhes |
|---|---|---|
| `RecomendadorBase` | Lógica principal de recomendação | Envolve a estratégia escolhida (cosseno por padrão); não é alterado pelos decorators. |
| `CacheDecorator` | Guarda o resultado de requisições idênticas | Chave = projeto (id, tipo, gênero, orçamento, prazo, competências, pesos) + candidatos (id, preço, disponibilidade, competências). Validade `ttlMs` (padrão 60 s, vindo da `ConfiguracaoDinamica`, que a governança pode alterar em tempo de execução; um `ttlMs` informado no pedido tem prioridade) e no máximo `maxEntradas` (padrão 500; quando enche, sai a entrada mais antiga). Pode ser desligado (`CACHE_ATIVO=false` ou ordem da governança), caso em que só repassa a chamada. Devolve cópia do `Map`, então mexer no resultado não contamina o cache. Contadores `acertos` e `erros`, também exportados como as métricas `cinebridge_cache_acertos_total` e `cinebridge_cache_erros_total`. |
| `AuditoriaDecorator` | Registra cada chamada | Projeto, nº de candidatos, selecionados, duração e sucesso/erro (falhas também são registradas e o erro é repropagado). Sai como linha JSON `auditoria_recomendacao` no console. |
| `CompressaoDecorator` | Comprime (gzip) a carga serializada da recomendação | Mantém o retorno `Map`; a carga e as estatísticas ficam em `ultimaCarga` e `ultimaEstatistica` (`bytesOriginais` × `bytesComprimidos`). `CompressaoDecorator.descomprimir(carga)` faz o inverso. |

**A ordem muda o comportamento.** Com `["cache","auditoria"]` a auditoria fica por fora e registra **todas** as chamadas, inclusive as que o cache respondeu. Com `["auditoria","cache"]` o cache fica por fora e a auditoria só registra o que **passou** pelo cache.

**Pilha definida em tempo de execução:**

```ts
const estrategia = aplicarDecoradores(new RecomendadorBase(), {
  decoradores: ["cache", "auditoria", "compressao"],
  cache: { ttlMs: 30000 },          // opcional
})
sistema.definirEstrategia(estrategia)  // nenhuma linha do SistemaRecomendacao muda
```

### Pilha de decoradores via API

Válido para qualquer estratégia, dentro de `parametros`:

| Parâmetro | Descrição |
|---|---|
| `decoradores` | lista, na ordem de empilhamento (o 1º fica mais perto do algoritmo): `"cache"`, `"auditoria"`, `"compressao"`. Lista vazia ou ausente = sem decorators. Nome inexistente = erro 400. |
| `cache` | opcional, ex.: `{ "ttlMs": 30000 }` (validade do cache em milissegundos; padrão 60000) |

`criarEstrategia` monta a pilha e **reaproveita a mesma pilha** para requisições com a mesma configuração (senão o cache nasceria vazio a cada chamada). Para ver o Decorator, troque só `decoradores` e veja que a equipe **não muda**.

**(Atividade 5)** Com `CACHE_RECOMENDACAO_PADRAO=true` (o padrão no `.env` da API), o `criarEstrategia` acrescenta `cache` à pilha **mesmo que o pedido não o peça** (quem já pediu `cache` não ganha um segundo). Com `false`, vale só o que o pedido informar.

#### Exemplo 8: pilha completa `cache` → `auditoria` → `compressao`

É o exemplo 1 da seção 6.2 com `decoradores`. Resultado esperado: **a mesma equipe do exemplo 1** (DIRETOR: 1 Ana Lima, EDITOR: 3 Fernanda Oliveira, SONOPLASTA: 15 Patrícia Almeida). **Envie duas vezes** e veja o experimento abaixo.

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": {
    "limiarMinimo": 0.2,
    "decoradores": ["cache", "auditoria", "compressao"]
  }
}
```

#### Exemplo 9: mesma pilha em outra ordem, `auditoria` por dentro

Resultado esperado: a mesma equipe do exemplo 1. Enviando duas vezes, só **uma** linha de auditoria (o cache responde antes de a auditoria ser chamada).

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "similiaridadecosseno",
  "parametros": {
    "limiarMinimo": 0.2,
    "decoradores": ["auditoria", "cache"]
  }
}
```

#### Exemplo 10: decorators com outra estratégia

É o exemplo 2 da seção 6.2 (`filtragemcolaborativa`) com `["cache","auditoria"]`. Resultado esperado: **a mesma equipe do exemplo 2** (DIRETOR: 25 Letícia Dias, EDITOR: 1 Ana Lima, SONOPLASTA: 13 Larissa Melo).

```json
{
  "id": 1,
  "genero": "DRAMA",
  "tipo": "FICÇÃO",
  "duracaoMin": 90,
  "orcamento": 150000,
  "prazo": "2026-03-10T00:00:00.000Z",
  "competencias": {
    "DIRETOR": [{ "nome": "Direção", "nivel": 5 }],
    "EDITOR": [{ "nome": "Edição", "nivel": 4 }],
    "SONOPLASTA": [{ "nome": "Som", "nivel": 5 }]
  },
  "pesos": { "DIRETOR": 3, "EDITOR": 2, "SONOPLASTA": 1 },
  "estrategia": "filtragemcolaborativa",
  "parametros": {
    "minAvaliacoes": 1,
    "decoradores": ["cache", "auditoria"]
  }
}
```

#### Auditoria do Decorator no log

```json
{"nivel":"info","timestamp":"...","servico":"cinebridge-api","evento":"auditoria_recomendacao","projetoId":"1","candidatos":9,"selecionados":[{"papel":"DIRETOR","profissionalId":"1"},{"papel":"EDITOR","profissionalId":"3"},{"papel":"SONOPLASTA","profissionalId":"15"}],"duracaoMs":0.4,"sucesso":true}
```

Em caso de falha, `"nivel":"error"`, `"sucesso":false` e o campo `erro`. (`candidatos` e `duracaoMs` variam conforme o banco e a máquina.) É diferente da linha `auditoria` da seção 8: aquela é do **Observer** (eventos de negócio) e esta é do **Decorator** (cada execução do algoritmo, com tempo).

#### Experimento para ver o Decorator trabalhando

Envie o exemplo 8 **duas vezes** e olhe o log da API (`docker compose logs -f cinebridge-api`).

1. Na pilha `["cache","auditoria","compressao"]`, aparecem **duas** linhas `"evento":"auditoria_recomendacao"` (a auditoria vê as duas chamadas), mas só a primeira executa o algoritmo; a segunda é respondida pelo cache.
2. Agora envie o exemplo 9 (`["auditoria","cache"]`) duas vezes: aparece **uma** linha (a segunda chamada nem chega à auditoria, o cache responde antes).
3. O resultado (a equipe) é **idêntico** ao do exemplo 1 da seção 6.2 nos três casos: os decorators não alteram a recomendação.

## A.4 Composite: hierarquia de serviços do projeto

```
ServicoProjeto (interface) ◄── calcularCusto() · listarSubservicos() · obterPrazo() · validar()
     ▲                     ▲
ServicoAtomico        PacoteServico ──── contém ──► 0..* ServicoProjeto (atômico OU outro pacote)
(folha: nome, custo,
 prazo, papel)
```

Exemplo de árvore (os números são os usados nos testes):

```
Filme (PacoteServico)                     custo 4200
└── Pós-produção (PacoteServico)
    ├── Edição     (atômico, R$ 1000, 01/03, EDITOR)
    ├── Áudio (PacoteServico)
    │   └── Mixagem (atômico, R$ 500,  10/03, SONOPLASTA)
    └── Visual (PacoteServico)
        ├── Coloração (atômico, R$ 700, 01/04, DIRETOR_FOTOGRAFIA)
        └── Efeitos (PacoteServico)
            └── VFX  (atômico, R$ 2000, 01/05, EFEITOS_VISUAIS)
```

| Operação | Serviço atômico | Pacote |
|---|---|---|
| `calcularCusto()` | o próprio custo | soma recursiva dos filhos |
| `listarSubservicos()` | lista vazia | filhos diretos |
| `obterPrazo()` | a sua data | datas de **todos** os atômicos da hierarquia |
| `validar()` | custo ≥ 0, data válida e papel existente no enum `Papel` | não vazio, **todos** os filhos válidos e (se houver limite) nenhum prazo acima dele |

Extras de `PacoteServico`: `adicionar`/`remover`, `atomicos()` (lista achatada), `profundidade()` e **proteção contra ciclos** (um pacote não pode conter a si mesmo, direta ou indiretamente).

**Integração com `Projeto`** (`Projetos/Modelo/projetos.ts`):

- `servicoPrincipal?: ServicoProjeto`: a raiz da hierarquia (`competencias` foi mantido, pois estratégias, validadores, fábricas e a API dependem dele).
- `calcularCustoTotal()`: apenas **delega** ao serviço principal, que propaga recursivamente (0 se não houver serviços).
- `validarEstrutura()`: serviços válidos **e** custo total ≤ orçamento **e** todos os prazos ≤ prazo do projeto.
- `clonar()` (Prototype) e `aplicarAjustes({ servicoPrincipal })` também tratam o serviço principal; a hierarquia é tratada como imutável e compartilhada entre clone e original.

Composite **não tem rota HTTP**: nenhum campo do JSON da API cria um `servicoPrincipal`. É exercitado pelos testes (A.5).

## A.5 Testes dos padrões das Atividades 1 a 3

| Arquivo | O que prova |
|---|---|
| `adapter/Adapter.test.ts` | Os 3 provedores de cada tipo seguem o **mesmo contrato** (mesmos testes rodados para cada um). Status de pagamento unificado; Stripe converte para centavos sem vazar isso ao negócio; arquivo inexistente, nota inválida e fuga de pasta (`..`, inclusive com barras do Windows) são tratados. **Integração:** trocar o adaptador injetado no `SistemaRecomendacao` (profissionais LinkedIn → Interno, armazenamento S3 → Google Cloud, os 3 gateways) não muda a lógica de negócio; sem adaptador configurado, erro claro. |
| `composite/Composite.test.ts` | Custo, prazo e validação corretos em pacotes de **1 a 4 níveis**; adicionar/remover; pacote vazio, serviço inválido, prazo acima do limite e ciclo são recusados. **Integração com `Projeto`:** `calcularCustoTotal` delega; `validarEstrutura` falha por orçamento estourado, prazo posterior ao do projeto ou serviço inválido; `clonar` e `aplicarAjustes` preservam/trocam a hierarquia. |
| `decorator/Decorator.test.ts` | **Cache:** a 2ª requisição idêntica não chega ao recomendador e é mais rápida (medido com relógio simulado e com tempo real); entradas diferentes não colidem; expira pelo TTL. **Auditoria:** registra todas as chamadas, duração e falhas. **Compressão:** a carga gzip é menor que a original e restaurável. **Composição:** pilhas em ordens diferentes dão o mesmo resultado da base; a ordem muda *o que a auditoria enxerga*; decorator desconhecido é rejeitado; o `SistemaRecomendacao` funciona com a pilha sem ser alterado; `criarEstrategia` com `decoradores` reaproveita a pilha. |

## A.6 Como estender

| Quero... | Faça |
|---|---|
| **Novo provedor de armazenamento** (ex.: Azure) | Implemente `SistemaArmazenamentoExterno` (ou use o SDK real) e crie `AdaptadorAzure implements AdaptadorArmazenamento` traduzindo as 3 chamadas. Injete com `configurarAdaptadores(new AdaptadorAzure())`. Nenhuma linha do `SistemaRecomendacao` muda. |
| **Novo gateway de pagamento** | Implemente `GatewayPagamento` e estenda `BaseAdaptadorPagamento` informando só o mapa de status do provedor. |
| **Nova fonte de profissionais** | Implemente `ApiProfissionalExterna` e estenda `BaseAdaptadorProfissional` com `traduzir(registro)` (registro bruto → `Profissional`). |
| **Novo tipo de serviço no Composite** | Implemente `ServicoProjeto` (4 métodos). Pode ser colocado dentro de qualquer `PacoteServico`; os algoritmos existentes não mudam. |
| **Novo decorator** (ex.: limite de taxa, métricas) | Estenda `DecoratorRecomendacao`, implemente `recomendar` chamando `this.strategy.recomendar(...)` e registre o nome no mapa de `decorator/MontadorDecoradores.ts`. Depois ele já pode ser pedido em `parametros.decoradores`. |
| **Novo tipo de projeto (ex.: realidade virtual)** | 1) acrescente o valor em `TipoProjeto` (na API) e na lista `TIPOS_PROJETO` de `cinebridge-projetos/src/enums.ts` (as colunas de tipo são texto, então **não precisa de migration**); 2) crie projeto (opcional), validador, recomendador e notificador; 3) crie `FabricaRealidadeVirtual extends FabricaProjeto`; 4) `registro.registrar(new FabricaRealidadeVirtual())` no `main.ts` da API. Nenhuma linha do orquestrador ou do `SistemaRecomendacao` muda. |
| Modelo pré-configurado de projeto | `new RegistroPrototipos().registrar("nome", projetoModelo)` e depois `.criar("nome", ajustes)` |
| Nova estratégia | classe que implementa `RecomendacaoStrategy` + nome em `src/Strategy/StrategyFactory.ts` |
| Novo observador geral | implemente `Observador` e adicione à lista do `SistemaRecomendacao` no `main.ts` da API |
| **Novo microsserviço** | copie a estrutura de um serviço existente (`cinebridge-projetos` é o mais simples), dê a ele `package.json`, `Dockerfile`, `.env` e banco próprios, e acrescente os containers no `docker-compose.yml`. Fale com os outros **apenas por filas** (novo contrato em `mensageria/`). |
| Nova operação sobre projeto ou profissional | implemente `VisitanteProjeto` e chame `projeto.aceitar(visitante)` |
| Outra regra de orquestração | herde `OrquestradorEquipe` e implemente os 3 passos abstratos (`orquestrar` não pode ser sobrescrito) |
| **Nova métrica de negócio** | Declare o contador, o medidor ou o histograma (`prom-client`) em `observabilidade/metricasApi.ts` (API) ou no `metricasDominio.ts` do serviço, com `registers: [registro]`, e atualize-o onde o fato acontece. Ela já aparece em `GET /metrics`; para vê-la no Grafana, acrescente o painel em `observabilidade/grafana/gerar_dashboards.py` e rode o script. |
| **Nova regra de governança** | Em `cinebridge-governanca/src/regras/`, implemente `Regra` (`nome`, `avaliar()` e, se quiser, `cadenciaMs`), use o `Ambiente` (métricas, publicador, Docker, auditoria, relógio e modo simulação) e registre a regra na lista do `main.ts`. Teste com relógio e dublês, como em `__tests__/regras.test.ts`. |
| **Novo tipo de ordem de configuração** | Acrescente o tipo a `MensagemConfiguracao` em `observabilidade/configuracaoRemota.ts` (cada serviço tem a sua cópia, pois não compartilham código) e passe um tratador para `iniciarConfiguracaoRemota(...)` no `main.ts` de quem deve aplicá-la. |
| **Observar um serviço novo** | Dê a ele `logger.ts`, `observabilidade/` (copie de um serviço existente), a rota `/metrics` (`registrarMetricas(app)`) e um *job* em `observabilidade/prometheus/prometheus.yml`; o log JSON já segue para o Loki pelo Alloy. |
