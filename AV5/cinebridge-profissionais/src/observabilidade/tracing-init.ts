// Este arquivo precisa ser o PRIMEIRO import do main.ts: o OpenTelemetry só consegue instrumentar
// os módulos (http, fastify...) que ainda não foram carregados.
import { iniciarTracing } from "./tracing";

iniciarTracing(process.env.SERVICE_NAME ?? "cinebridge-profissionais");
