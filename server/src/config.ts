import type { FastpayConfig } from './fastpay.ts'
import { DEFAULT_PASSWORD_COST } from './security.ts'

/** Settings, from the environment (the server's .env, written once at setup and never in the repository). */
/** Facebook sign-in and replies. Off (and said so) until the app secret and the token key are set. */
export interface FacebookConfig {
  appId: string
  /** From the FB_APP_SECRET secret; never in the repository. */
  appSecret: string
  /** The Facebook Login for Business configuration (what is asked for at sign-in); empty: classic scopes. */
  configId: string
  /**
   * The Unified Login configuration for connecting Instagram accounts (Meta's "Instagram API (Unified Login)",
   * a public number like the app id); empty: Instagram cannot be connected.
   */
  igConfigId: string
  /** Like 'v27.0'. */
  graphVersion: string
  /** Where sign-in returns: the site. */
  siteUrl: string
  /** The API's own public address (sign-in's redirect address, the webhook). */
  apiUrl: string
  /** AES-256 key for the page tokens kept in the database (TOKEN_KEY, made on the server at setup). */
  tokenKey: Buffer | null
}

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
  facebook: FacebookConfig
  /**
   * Where the server's backup helper takes requests and reports (OPS_DIR; on the server /ops, see
   * deploy/docker-compose.yml); null: backups and full images cannot be run from the console here.
   */
  opsDir: string | null
  /**
   * Paying online with FastPay: the store's id and password (FASTPAY_STORE_ID, FASTPAY_STORE_PASSWORD, from
   * GitHub's secrets), FASTPAY_ENVIRONMENT (production, or staging to test) and, for refunds of payments made on
   * FastPay's page, FASTPAY_REFUND_SECRET_KEY; null until the id and password are set.
   */
  fastpay: FastpayConfig | null
}

/** Whether Facebook sign-in and replies can work (the secrets are there). */
export const facebookReady = (facebook: FacebookConfig) => Boolean(facebook.appId && facebook.appSecret && facebook.tokenKey)

/** Whether Instagram accounts can be connected: Facebook is ready and the Unified Login configuration is set. */
export const instagramReady = (facebook: FacebookConfig) => facebookReady(facebook) && Boolean(facebook.igConfigId)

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

  const appId = (env.FB_APP_ID ?? '').trim()
  if (appId && !/^\d{5,20}$/.test(appId)) throw new ConfigError('FB_APP_ID must be the app number')
  const configId = (env.FB_CONFIG_ID ?? '').trim()
  if (configId && !/^\d{5,20}$/.test(configId)) throw new ConfigError('FB_CONFIG_ID must be the configuration number')
  const igConfigId = (env.FB_IG_CONFIG_ID ?? '').trim()
  if (igConfigId && !/^\d{5,20}$/.test(igConfigId)) throw new ConfigError('FB_IG_CONFIG_ID must be the configuration number')
  const graphVersion = (env.FB_GRAPH_VERSION ?? 'v27.0').trim()
  if (!/^v\d{2}\.\d$/.test(graphVersion)) throw new ConfigError('FB_GRAPH_VERSION must look like v27.0')
  const rawKey = (env.TOKEN_KEY ?? '').trim()
  if (rawKey && !/^[0-9a-f]{64}$/i.test(rawKey)) throw new ConfigError('TOKEN_KEY must be 64 hex characters')
  const siteUrl = (env.SITE_URL ?? 'https://welambot.com').replace(/\/+$/, '')
  const apiUrl = (env.API_URL ?? 'https://api.welambot.com').replace(/\/+$/, '')
  const opsDir = (env.OPS_DIR ?? '').trim()
  if (opsDir && !opsDir.startsWith('/')) throw new ConfigError('OPS_DIR must be a full path')
  const storeId = (env.FASTPAY_STORE_ID ?? '').trim()
  const storePassword = (env.FASTPAY_STORE_PASSWORD ?? '').trim()
  const fastpayEnvironment = (env.FASTPAY_ENVIRONMENT ?? '').trim() || 'production'
  const refundKey = (env.FASTPAY_REFUND_SECRET_KEY ?? '').trim()
  if (fastpayEnvironment !== 'production' && fastpayEnvironment !== 'staging') throw new ConfigError('FASTPAY_ENVIRONMENT must be production or staging')
  for (const [name, value] of [['SITE_URL', siteUrl], ['API_URL', apiUrl]]) {
    if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(value as string)) throw new ConfigError(`${name} must be an origin`)
  }
  return {
    port: number(env, 'PORT', 8080),
    mongoUrl,
    corsOrigins,
    trustProxy: env.TRUST_PROXY === '1',
    cookieSecure: env.COOKIE_SECURE !== '0',
    release: (env.RELEASE ?? 'dev').slice(0, 40),
    passwordCost,
    facebook: {
      appId,
      appSecret: (env.FB_APP_SECRET ?? '').trim(),
      configId,
      igConfigId,
      graphVersion,
      siteUrl,
      apiUrl,
      tokenKey: rawKey ? Buffer.from(rawKey, 'hex') : null,
    },
    opsDir: opsDir || null,
    fastpay: storeId && storePassword ? { storeId, storePassword, environment: fastpayEnvironment, refundKey: refundKey || null } : null,
  }
}
