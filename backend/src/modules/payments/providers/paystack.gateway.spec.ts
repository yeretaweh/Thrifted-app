import { createHmac } from 'node:crypto';
import { PaystackGateway } from './paystack.gateway';

const SECRET = 'sk_test_placeholder';
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('PaystackGateway', () => {
  it('initialises a transaction in pesewas with the chosen channel', async () => {
    const fetch = jest.fn().mockReturnValue(reply(200, { status: true, message: 'ok', data: { authorization_url: 'https://checkout.paystack.com/abc', access_code: 'abc', reference: 'R' } }));
    const gw = new PaystackGateway(SECRET, 'https://api.paystack.co', fetch);
    const out = await gw.initialize({ reference: 'R', amountMinor: 39_500, currency: 'GHS', email: 'a@b.c', channels: ['mobile_money'], callbackUrl: 'http://app/cb', metadata: { orderNumber: 'TW-1' } });
    expect(out).toEqual({ authorizationUrl: 'https://checkout.paystack.com/abc', accessCode: 'abc' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.paystack.co/transaction/initialize');
    expect(init.headers.Authorization).toBe(`Bearer ${SECRET}`);
    expect(JSON.parse(init.body)).toMatchObject({ amount: 39_500, currency: 'GHS', reference: 'R', channels: ['mobile_money'], callback_url: 'http://app/cb' });
  });

  it('maps verification results, including Mobile Money and card details', async () => {
    const fetch = jest
      .fn()
      .mockReturnValueOnce(reply(200, { status: true, message: 'ok', data: { status: 'success', amount: 100, currency: 'GHS', channel: 'mobile_money', id: 42, paid_at: '2026-11-04T10:00:00Z', authorization: { bank: 'MTN', last4: '4567' } } }))
      .mockReturnValueOnce(reply(200, { status: true, message: 'ok', data: { status: 'success', amount: 100, currency: 'GHS', channel: 'card', authorization: { brand: 'visa', last4: '4081' } } }))
      .mockReturnValueOnce(reply(200, { status: true, message: 'ok', data: { status: 'ongoing', amount: 100, currency: 'GHS' } }));
    const gw = new PaystackGateway(SECRET, 'https://api.paystack.co', fetch);
    expect(await gw.verify('R1')).toMatchObject({ status: 'success', amountMinor: 100, channelDetail: 'MTN ••••4567', providerTransactionId: '42' });
    expect((await gw.verify('R2')).channelDetail).toBe('Visa ••••4081');
    expect((await gw.verify('R3')).status).toBe('pending');
  });

  it('turns provider errors and outages into 502s without leaking provider messages', async () => {
    const gw1 = new PaystackGateway(SECRET, 'https://api.paystack.co', jest.fn().mockReturnValue(reply(400, { status: false, message: 'Invalid key for merchant 123' })));
    await expect(gw1.verify('R')).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_ERROR', message: expect.not.stringContaining('merchant') });
    const gw2 = new PaystackGateway(SECRET, 'https://api.paystack.co', jest.fn().mockRejectedValue(new Error('ECONNRESET')));
    await expect(gw2.verify('R')).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
  });

  it('verifies x-paystack-signature over the raw body', () => {
    const gw = new PaystackGateway(SECRET, 'https://api.paystack.co');
    const body = Buffer.from('{"event":"charge.success","data":{"reference":"R"}}');
    const good = createHmac('sha512', SECRET).update(body).digest('hex');
    expect(gw.verifySignature(body, good)).toBe(true);
    expect(gw.verifySignature(body, good.toUpperCase())).toBe(true);
    expect(gw.verifySignature(Buffer.from(body.toString() + ' '), good)).toBe(false);
    expect(gw.verifySignature(body, undefined)).toBe(false);
    expect(gw.verifySignature(body, 'not-hex')).toBe(false);
    expect(gw.verifySignature(body, createHmac('sha512', 'other').update(body).digest('hex'))).toBe(false);
  });

  it('builds stable idempotency keys from webhook events', () => {
    const gw = new PaystackGateway(SECRET, 'https://api.paystack.co');
    expect(gw.parseWebhook({ event: 'charge.success', data: { id: 9, reference: 'R' } })).toMatchObject({ eventKey: 'paystack:charge.success:9', type: 'charge.success', reference: 'R' });
    expect(gw.parseWebhook({ event: 'refund.processed', data: { transaction_reference: 'R2' } })).toMatchObject({ type: 'refund.processed', reference: 'R2' });
    expect(gw.parseWebhook({ event: 'subscription.create', data: {} }).type).toBe('other');
  });
});
