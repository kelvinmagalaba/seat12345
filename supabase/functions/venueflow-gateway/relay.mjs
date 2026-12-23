import { createHmac, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'

function check(ok, status = 400) {
  if (!ok) throw new Response(null, { status })
}
function equal(a, b) {
  if (!a || !b) return false
  const left = Buffer.from(a),
    right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
const hmac = (algo, key, text, encoding = 'base64') => createHmac(algo, key).update(text).digest(encoding)
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const bearer = (token) => ({ Authorization: 'Bearer ' + token })
const json = (body, headers = {}) => ({
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export function gateway(env, request = fetch) {
  function secret(name) {
    const value = env[name]
    check(value?.trim(), 503)
    return value
  }
  async function call(url, init) {
    const res = await request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(5500) })
    check(res.ok, res.status === 404 ? 404 : 502)
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }
  const backend = (path, body) =>
    call(secret('VF_API_ORIGIN') + '/api/v1/public/gateway/' + path, {
      ...(body ? json(body) : {}),
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Token': secret('WEBHOOK_TOKEN') },
    })
  const flw = (path, body) =>
    call(
      'https://api.flutterwave.com/v3/' + path,
      body ? json(body, bearer(secret('FLW_SECRET_KEY'))) : { headers: bearer(secret('FLW_SECRET_KEY')) },
    )
  const status = (reference, delivered) =>
    backend('delivery', { reference, status: delivered ? 'Delivered' : 'Failed' })
  async function send(id) {
    // A one-shot, locked database claim supplies all trusted recipient and template fields.
    const m = await backend('claim/' + id, {})
    check(m.id === id, 403)
    let ref
    if (m.channel === 'SMS') {
      const from = secret('TWILIO_FROM')
      const auth = Buffer.from(secret('TWILIO_ACCOUNT_SID') + ':' + secret('TWILIO_AUTH_TOKEN')).toString(
        'base64',
      )
      const body = new URLSearchParams({
        From: from,
        To: m.destination,
        Body: m.message,
        StatusCallback: secret('GATEWAY_URL') + '/twilio',
      })
      const reply = await call(
        'https://api.twilio.com/2010-04-01/Accounts/' + secret('TWILIO_ACCOUNT_SID') + '/Messages.json',
        { method: 'POST', headers: { Authorization: 'Basic ' + auth }, body },
      )
      ref = reply.sid
    } else if (m.channel === 'Email') {
      const reply = await call(
        'https://api.resend.com/emails',
        json(
          {
            from: secret('RESEND_FROM'),
            to: [m.destination],
            subject: 'Your event invitation',
            text: m.message,
          },
          { ...bearer(secret('RESEND_API_KEY')), 'Idempotency-Key': id },
        ),
      )
      ref = reply.id
    } else if (m.channel === 'WhatsApp') {
      const parameters = JSON.parse(m.variables).map((text) => ({ type: 'text', text }))
      check(parameters.length === 3)
      const reply = await call(
        'https://graph.facebook.com/' + secret('META_VERSION') + '/' + secret('META_PHONE_ID') + '/messages',
        json(
          {
            messaging_product: 'whatsapp',
            to: m.destination,
            type: 'template',
            template: {
              name: secret('META_TEMPLATE'),
              language: { code: secret('META_LANGUAGE') },
              components: [{ type: 'body', parameters }],
            },
          },
          bearer(secret('META_TOKEN')),
        ),
      )
      ref = reply.messages?.[0]?.id
    }
    check(typeof ref === 'string' && ref.length > 0, 502)
    return Response.json({ reference: m.channel + ':' + ref })
  }

  return async (req) => {
    try {
      const url = new URL(req.url)
      const [action, id, extra] = url.pathname.split('/venueflow-gateway/').pop().split('/')
      check(!extra, 404)
      if (action === 'health' && req.method === 'GET') return Response.json({ ready: true })
      check(
        secret('GATEWAY_TOKEN').length >= 32 &&
          secret('WEBHOOK_TOKEN').length >= 32 &&
          env.GATEWAY_TOKEN !== env.WEBHOOK_TOKEN &&
          /^https:\/\/[^/]+$/.test(secret('VF_API_ORIGIN')),
        503,
      )
      const internal = () =>
        check(equal(req.headers.get('Authorization'), 'Bearer ' + secret('GATEWAY_TOKEN')), 401)
      if (req.method === 'GET' && action === 'checkout' && uuid.test(id)) {
        const order = await backend('orders/' + id)
        check(order.id === id && order.status === 'Pending', 409)
        check(secret('FLW_CURRENCIES').split(',').includes(order.currency), 422)
        const reply = await flw('payments', {
          tx_ref: id,
          amount: order.amount,
          currency: order.currency,
          redirect_url: secret('VF_API_ORIGIN') + '/?payment=return',
          customer: { email: order.email },
        })
        const target = new URL(reply.data.link)
        check(target.origin === 'https://checkout.flutterwave.com', 502)
        return Response.redirect(target, 303)
      }
      if (req.method === 'GET' && action === 'payments' && uuid.test(id)) {
        internal()
        const { data } = await flw('transactions/verify_by_reference?tx_ref=' + id)
        check(data?.tx_ref === id && data.id && Number.isFinite(Number(data.amount)), 422)
        return Response.json({
          order: id,
          reference: 'FLW:' + data.id,
          currency: data.currency,
          amount: Number(data.amount),
          status: data.status === 'successful' ? 'Paid' : data.status === 'failed' ? 'Failed' : 'Pending',
        })
      }
      if (req.method === 'GET' && action === 'meta') {
        check(
          url.searchParams.get('hub.mode') === 'subscribe' &&
            equal(url.searchParams.get('hub.verify_token'), secret('META_VERIFY_TOKEN')),
          403,
        )
        return new Response(url.searchParams.get('hub.challenge'), {
          headers: { 'Content-Type': 'text/plain' },
        })
      }
      check(req.method === 'POST', 405)
      check(Number(req.headers.get('content-length') || 0) <= 262144, 413)
      const raw = await req.text()
      check(raw.length <= 262144, 413)
      if (action === 'messages') {
        internal()
        const msg = JSON.parse(raw)
        check(uuid.test(msg.id) && req.headers.get('Idempotency-Key') === msg.id)
        return await send(msg.id)
      }
      if (action === 'flutterwave') {
        check(equal(req.headers.get('verif-hash'), secret('FLW_SECRET_HASH')), 403)
        const hook = JSON.parse(raw)
        if (hook.event === 'charge.completed' && uuid.test(hook.data?.tx_ref))
          await backend('payments/' + hook.data.tx_ref, {})
      } else if (action === 'twilio') {
        const fields = new URLSearchParams(raw)
        const base =
          secret('GATEWAY_URL') +
          '/twilio' +
          [...fields.keys()]
            .sort()
            .map((k) => k + fields.get(k))
            .join('')
        check(
          equal(req.headers.get('X-Twilio-Signature'), hmac('sha1', secret('TWILIO_AUTH_TOKEN'), base)),
          403,
        )
        const state = fields.get('MessageStatus')
        if (['delivered', 'failed', 'undelivered'].includes(state))
          await status('SMS:' + fields.get('MessageSid'), state === 'delivered')
      } else if (action === 'meta') {
        check(
          equal(
            req.headers.get('X-Hub-Signature-256'),
            'sha256=' + hmac('sha256', secret('META_APP_SECRET'), raw, 'hex'),
          ),
          403,
        )
        for (const entry of JSON.parse(raw).entry || [])
          for (const { value } of entry.changes || []) {
            if (value?.metadata?.phone_number_id !== secret('META_PHONE_ID')) continue
            for (const s of value.statuses || [])
              if (['delivered', 'read', 'failed'].includes(s.status))
                await status('WhatsApp:' + s.id, s.status !== 'failed')
            for (const m of value.messages || [])
              if (
                m.type === 'text' &&
                /^\d{7,15}$/.test(m.from) &&
                /^(stop|unsubscribe|acha)$/i.test(m.text.body.trim())
              )
                await backend('unsubscribe', { phone: m.from })
          }
      } else if (action === 'resend') {
        const stamp = req.headers.get('svix-timestamp'),
          msg = req.headers.get('svix-id')
        check(msg && Math.abs(Date.now() / 1000 - Number(stamp)) <= 300, 403)
        const key = Buffer.from(secret('RESEND_WEBHOOK_SECRET').replace(/^whsec_/, ''), 'base64')
        const expected = 'v1,' + hmac('sha256', key, msg + '.' + stamp + '.' + raw)
        check(
          req.headers
            .get('svix-signature')
            ?.split(' ')
            .some((s) => equal(s, expected)),
          403,
        )
        const hook = JSON.parse(raw)
        if (['email.delivered', 'email.failed', 'email.bounced'].includes(hook.type))
          await status('Email:' + hook.data.email_id, hook.type === 'email.delivered')
      } else return new Response(null, { status: 404 })
      return Response.json({ ok: true })
    } catch (e) {
      if (e instanceof Response) return e
      return new Response(null, { status: e instanceof SyntaxError ? 400 : 502 })
    }
  }
}
