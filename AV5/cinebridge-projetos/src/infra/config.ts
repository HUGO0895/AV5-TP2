/** Configuração lida de variáveis de ambiente (no Docker vêm de env/*.env via docker-compose). */

export interface ConfigBanco {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

/** `portaPadrao` é a porta publicada no host (rodar fora do Docker); dentro da rede Docker use DB_PORT=5432. */
export function configBanco(portaPadrao: number, nomePadrao: string): ConfigBanco {
  return {
    host: process.env.DB_HOST ?? "localhost",
    port: Number(process.env.DB_PORT ?? portaPadrao),
    username: process.env.DB_USER ?? "cinebridge",
    password: process.env.DB_PASS ?? "cinebridge",
    database: process.env.DB_NAME ?? nomePadrao,
  };
}

export function urlRabbit(): string {
  if (process.env.RABBITMQ_URL) return process.env.RABBITMQ_URL;
  const u = encodeURIComponent(process.env.RABBITMQ_USER ?? "guest");
  const s = encodeURIComponent(process.env.RABBITMQ_PASS ?? "guest");
  const host = process.env.RABBITMQ_HOST ?? "localhost";
  const porta = process.env.RABBITMQ_PORT ?? "5672";
  return `amqp://${u}:${s}@${host}:${porta}`;
}

export const portaHttp = (padrao: number): number => Number(process.env.PORT ?? padrao);
