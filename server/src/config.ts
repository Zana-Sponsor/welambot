import { DEFAULT_PASSWORD_COST } from './security.ts'

/** Settings, from the environment (the server's .env, written once at setup and never in the repository). */
export interface Config {
  port: number
  mongoUrl: string
  /** Sites allowed to call the API from a browser (with the sign-in cookie). */
  corsOrigins: readonly string[]
  /** Behind Caddy: the visitor's address is the last X-Forwarded-For entry. */
  trustProxy: boolean
  /** Secure cookies (HTTPS only). Off only for local runs over plain HTTP. */
  cookieSecure: boolean
  /** The deployed version (git commit), shown by /health. */
  release: string
  /** scrypt cost (log2 N) for new password hashes. */
  passwordCost: number
}

export class ConfigError extends Error {}

function number(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value)) throw new ConfigError(`${name} must be a whole number`)
  return value
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mongoUrl = env.MONGO_URL ?? ''
  if (!/^mongodb(\+srv)?:\/\//.test(mongoUrl)) throw new ConfigError('MONGO_URL must be a mongodb:// address')
  const corsOrigins = (env.CORS_ORIGINS ?? 'https://welambot.com,https://www.welambot.com')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
  for (const origin of corsOrigins) {
    if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) throw new ConfigError(`CORS_ORIGINS: ${origin} is not an origin`)
  }
  const passwordCost = number(env, 'PASSWORD_COST', DEFAULT_PASSWORD_COST)
  if (passwordCost < 15 || passwordCost > 18) throw new ConfigError('PASSWORD_COST must be 15 to 18')
  return {
    port: number(env, 'PORT', 8080),
    mongoUrl,
    corsOrigins,
    trustProxy: env.TRUST_PROXY === '1',
    cookieSecure: env.COOKIE_SECURE !== '0',
    release: (env.RELEASE ?? 'dev').slice(0, 40),
    passwordCost,
  }
}
