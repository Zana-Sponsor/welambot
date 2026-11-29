/*
 * Notices on WhatsApp (the WhatsApp Business Cloud API): an admin's notice also goes, as an approved template
 * message, to every customer who saved a number in Profile (one number per account). Off until the business
 * number is set up: WHATSAPP_TOKEN (a permanent system-user token), WHATSAPP_PHONE_ID (the sending number's
 * id) and WHATSAPP_TEMPLATE (an approved template whose body has two parameters: the title and the text).
 */

export interface WhatsAppConfig {
  token: string
  phoneNumberId: string
  template: string
  /** The template's language code, as approved (en, ar, ...). */
  language: string
  graphVersion: string
}

export interface WhatsAppSender {
  /** Sends one notice; true when WhatsApp accepted it. */
  send(to: string, title: string, body: string): Promise<boolean>
}

/** The settings from the environment, or null while any part is missing (WhatsApp is then off). */
export function whatsappConfig(env: Record<string, string | undefined>, graphVersion: string): WhatsAppConfig | null {
  const token = (env.WHATSAPP_TOKEN ?? '').trim()
  const phoneNumberId = (env.WHATSAPP_PHONE_ID ?? '').trim()
  const template = (env.WHATSAPP_TEMPLATE ?? '').trim()
  if (!token || !/^\d{5,20}$/.test(phoneNumberId) || !/^[a-z0-9_]{1,512}$/.test(template)) return null
  return { token, phoneNumberId, template, language: (env.WHATSAPP_LANG ?? 'en').trim() || 'en', graphVersion }
}

export function createWhatsApp(config: WhatsAppConfig, fetcher: typeof fetch = fetch): WhatsAppSender {
  const url = `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`
  return {
    async send(to, title, body) {
      try {
        const response = await fetcher(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            // E.164 without the +.
            to: to.replace(/^\+/, ''),
            type: 'template',
            template: {
              name: config.template,
              language: { code: config.language },
              components: [{ type: 'body', parameters: [{ type: 'text', text: title.slice(0, 200) }, { type: 'text', text: body.slice(0, 900) }] }],
            },
          }),
          signal: AbortSignal.timeout(10_000),
        })
        return response.ok
      } catch {
        return false
      }
    },
  }
}

/** Sends to each number in turn (WhatsApp limits how fast a new business number may send). */
export async function sendToAll(sender: WhatsAppSender, numbers: readonly string[], title: string, body: string, gapMs = 100): Promise<{ sent: number; failed: number }> {
  let sent = 0
  let failed = 0
  for (const number of numbers) {
    if (await sender.send(number, title, body)) sent++
    else failed++
    if (gapMs > 0) await new Promise((resolve) => setTimeout(resolve, gapMs))
  }
  return { sent, failed }
}
