import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { gateway } from '../functions/venueflow-gateway/relay.mjs'

const id = crypto.randomUUID(),
  base = 'https://example.test/functions/v1/venueflow-gateway'
const env = {
  VF_API_ORIGIN: 'https://test.invalid',
  GATEWAY_URL: base,
  GATEWAY_TOKEN: crypto.randomUUID(),
  WEBHOOK_TOKEN: crypto.randomUUID(),
  META_VERIFY_TOKEN: 'challenge',
  META_VERSION: 'v23.0',
  META_PHONE_ID: '123',
  META_TEMPLATE: 'invitation',
  META_LANGUAGE: 'sw',
  META_TOKEN: 'demo',
  META_APP_SECRET: 'test-meta',
  RESEND_FROM: 'test@example.test',
  RESEND_API_KEY: 'fixture',
  TWILIO_ACCOUNT_SID: 'example',
  TWILIO_AUTH_TOKEN: 'fixture',
  TWILIO_FROM: 'Example',
  FLW_CURRENCIES: 'TZS',
  FLW_SECRET_KEY: 'fixture',
  FLW_SECRET_HASH: 'fixture',
}
const auth = { Authorization: 'Bearer ' + env.GATEWAY_TOKEN, 'Idempotency-Key': id }
const req = (path, body, headers = {}) =>
  new Request(base + '/' + path, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    headers,
  })
test('closed without credentials, rejects unsigned hooks and unauthenticated claims', async () => {
  const none = () => assert.fail('Unexpected network call')
  assert.equal((await gateway({}, none)(req('messages', { id }, auth))).status, 503)
  const api = gateway(env, none)
  assert.equal((await api(req('messages', { id }))).status, 401)
  for (const hook of ['meta', 'twilio', 'flutterwave', 'resend'])
    assert.equal((await api(req(hook, {}))).status, 403)
})
for (const channel of ['SMS', 'WhatsApp', 'Email'])
  test(channel + ' uses the stored claim exactly once', async () => {
    let done = false,
      count = 0
    const handler = gateway(env, async (url, init) => {
      if (url.endsWith('/claim/' + id)) {
        assert.equal(init.headers['X-Webhook-Token'], env.WEBHOOK_TOKEN)
        if (done) return new Response(null, { status: 404 })
        done = true
        return Response.json({
          id,
          channel,
          destination: 'approved',
          message: 'Test',
          variables: '["A","B","C"]',
        })
      }
      count++
      if (channel === 'WhatsApp')
        assert.equal(JSON.parse(init.body).template.components[0].parameters.length, 3)
      assert.ok(init.body.toString().includes('approved'))
      return Response.json({ sid: 'ref', id: 'ref', messages: [{ id: 'ref' }] })
    })
    const message = () => handler(req('messages', { id, destination: 'other' }, auth))
    assert.deepEqual(await (await message()).json(), { reference: channel + ':ref' })
    assert.equal((await message()).status, 404)
    assert.equal(count, 1)
  })
test('Flutterwave checkout and independent reference verification', async () => {
  const api = gateway(env, async (url, init) => {
    if (url.endsWith('/orders/' + id))
      return Response.json({
        id,
        currency: 'TZS',
        amount: 400,
        status: 'Pending',
        email: 'test@example.test',
      })
    if (url.endsWith('/payments')) {
      assert.equal(JSON.parse(init.body).amount, 400)
      return Response.json({ data: { link: 'https://checkout.flutterwave.com/test' } })
    }
    assert.ok(url.endsWith('verify_by_reference?tx_ref=' + id))
    return Response.json({ data: { id: 25, tx_ref: id, amount: 400, currency: 'TZS', status: 'successful' } })
  })
  assert.equal((await api(req('checkout/' + id))).status, 303)
  assert.deepEqual(await (await api(req('payments/' + id, null, auth))).json(), {
    reference: 'FLW:25',
    order: id,
    status: 'Paid',
    currency: 'TZS',
    amount: 400,
  })
})
test('Meta verifies raw payload and records STOP', async () => {
  const body = {
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: '123' },
              messages: [{ from: '255123456789', type: 'text', text: { body: 'STOP' } }],
            },
          },
        ],
      },
    ],
  }
  const sig = createHmac('sha256', env.META_APP_SECRET).update(JSON.stringify(body)).digest('hex')
  let calls = 0
  const api = gateway(env, async (url, init) => {
    assert.ok(url.endsWith('/unsubscribe'))
    assert.equal(JSON.parse(init.body).phone, '255123456789')
    calls++
    return new Response(null, { status: 200 })
  })
  assert.equal((await api(req('meta', body, { 'x-hub-signature-256': 'sha256=' + sig }))).status, 200)
  assert.equal(calls, 1)
})
