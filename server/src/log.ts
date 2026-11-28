/*
 * One JSON line per event on stdout; Docker keeps the lines (10 MB × 5 per container). Never log passwords,
 * tokens, cookies or request bodies.
 */

export type Fields = Record<string, unknown>

export interface Logger {
  info(message: string, fields?: Fields): void
  warn(message: string, fields?: Fields): void
  error(message: string, fields?: Fields): void
  child(fields: Fields): Logger
}

function errorFields(value: unknown): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack?.split('\n').slice(0, 6).join('\n') }
  return value
}

export function createLogger(base: Fields = {}, write: (line: string) => void = (line) => process.stdout.write(`${line}\n`)): Logger {
  const emit = (level: string, message: string, fields: Fields = {}) => {
    const entry: Fields = { time: new Date().toISOString(), level, msg: message, ...base }
    for (const [key, value] of Object.entries(fields)) entry[key] = errorFields(value)
    write(JSON.stringify(entry))
  }
  return {
    info: (message, fields) => emit('info', message, fields),
    warn: (message, fields) => emit('warn', message, fields),
    error: (message, fields) => emit('error', message, fields),
    child: (fields) => createLogger({ ...base, ...fields }, write),
  }
}

/** A logger that keeps nothing (tests). */
export const silentLogger: Logger = { info() {}, warn() {}, error() {}, child: () => silentLogger }
