async function inbox(path, options) {
  const base = process.env.PAS_TEST_MAILPIT_URL
  if (!base) throw new Error('PAS_TEST_MAILPIT_URL is required for the local SMTP fixture')
  const response = await fetch(new URL(path, base), options)
  if (!response.ok) throw new Error(`Mailpit request failed (${response.status})`)
  return response.json()
}

export async function messageIds() {
  const { messages } = await inbox('/api/v1/messages?limit=500')
  return new Set(messages.map((message) => message.ID))
}

export async function newMessage(to, seen, subject) {
  const { messages } = await inbox('/api/v1/messages?limit=500')
  const match = messages.find(
    (message) =>
      !seen.has(message.ID) &&
      message.To.some((recipient) => recipient.Address === to) &&
      (!subject || subject.test(message.Subject))
  )
  return match && inbox(`/api/v1/message/${match.ID}`)
}

export async function waitForMessage(to, seen, subject) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const message = await newMessage(to, seen, subject)
    if (message) return message
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Expected message did not reach the local SMTP sink')
}

export async function nextLoginOtp(to, seen) {
  const message = await waitForMessage(to, seen, /sign.in code/i)
  const code = message.Text.match(/(?<!\d)\d{6}(?!\d)/)?.[0]
  if (!code || !message.HTML.includes(code))
    throw new Error('OTP missing from the SMTP message variants')
  return code
}

export function messageLink(message, path) {
  const text = message.Text.match(/https?:\/\/[^\s<>"']+/g) ?? []
  const link = text.map((value) => URL.parse(value)).find((url) => url?.pathname.endsWith(path))
  if (!link || !message.HTML.includes(link.href.replaceAll('&', '&amp;'))) {
    throw new Error('Action link missing from the SMTP message variants')
  }
  return link
}

export function rejectSmtpRecipients(reject) {
  return inbox('/api/v1/chaos', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ Recipient: { ErrorCode: 550, Probability: reject ? 100 : 0 } }),
  })
}
