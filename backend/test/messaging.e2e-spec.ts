import { io, Socket } from 'socket.io-client';
import { api, bearer, createListing, createTestApp, registerBuyer, registerSeller, Session, TestApp } from './utils/harness';

describe('Buyer–seller messaging and realtime', () => {
  let t: TestApp;
  let seller: Session;
  let buyer: Session;
  let productId: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    seller = await registerSeller(t);
    buyer = await registerBuyer(t);
    productId = (await createListing(t, seller)).id;
  });
  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await t.close();
  });

  function connect(token: string): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const s = io(`${t.url}/realtime`, { auth: { token }, transports: ['websocket'], reconnection: false });
      sockets.push(s);
      s.on('ready', () => resolve(s));
      s.on('auth_error', (e) => reject(new Error(e.code)));
      s.on('connect_error', reject);
    });
  }
  const next = <T>(s: Socket, event: string) => new Promise<T>((resolve) => s.once(event, resolve));

  it('a buyer starts a product thread; the seller is notified in real time and replies', async () => {
    const sellerSocket = await connect(seller.token);
    const buyerSocket = await connect(buyer.token);
    const incoming = next<{ conversationId: string; message: { from: string; body: string } }>(sellerSocket, 'message:new');
    const notified = next<{ type: string; link: string }>(sellerSocket, 'notification:new');

    const started = await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, productId, body: 'Is this still available?' }).expect(201);
    const c = started.body.data;
    expect(c).toMatchObject({ sellerId: seller.user.sellerId, productId, buyerName: 'Test Buyer', messages: [{ from: 'buyer', body: 'Is this still available?' }] });
    expect(c.subject).toMatch(/Zara Floral Wrap Dress/);
    expect((await incoming).message.body).toBe('Is this still available?');
    expect((await notified)).toMatchObject({ type: 'message', link: `/seller-hub/messages/${c.id}` });

    expect((await t.http().get(api('/conversations/unread-count')).set(bearer(seller.token))).body.data.unread).toBe(1);
    const reply = next<{ message: { from: string; body: string } }>(buyerSocket, 'message:new');
    await t.http().post(api(`/conversations/${c.id}/messages`)).set(bearer(seller.token)).send({ body: 'Yes! Size S and M left.' }).expect(201);
    expect((await reply).message).toMatchObject({ from: 'seller', body: 'Yes! Size S and M left.' });
    expect((await t.http().get(api('/conversations/unread-count')).set(bearer(seller.token))).body.data.unread).toBe(0); // replying reads it

    // Read receipts.
    expect((await t.http().get(api('/conversations/unread-count')).set(bearer(buyer.token))).body.data.unread).toBe(1);
    const receipt = next<{ side: string }>(sellerSocket, 'conversation:read');
    await t.http().post(api(`/conversations/${c.id}/read`)).set(bearer(buyer.token)).expect(200);
    expect((await receipt).side).toBe('buyer');
    expect((await t.http().get(api('/conversations/unread-count')).set(bearer(buyer.token))).body.data.unread).toBe(0);

    const history = await t.http().get(api(`/conversations/${c.id}`)).set(bearer(buyer.token)).expect(200);
    expect(history.body.data.messages.map((m: { from: string }) => m.from)).toEqual(['buyer', 'seller']);
  });

  it('reuses one thread per buyer, shop and product', async () => {
    const b = await registerBuyer(t);
    const a = await t.http().post(api('/conversations')).set(bearer(b.token)).send({ sellerId: seller.user.sellerId, productId, body: 'First' }).expect(201);
    const again = await t.http().post(api('/conversations')).set(bearer(b.token)).send({ sellerId: seller.user.sellerId, productId, body: 'Second' }).expect(201);
    expect(again.body.data.id).toBe(a.body.data.id);
    expect(again.body.data.messages).toHaveLength(2);
    const found = await t.http().get(api('/conversations/find')).query({ sellerId: seller.user.sellerId, productId }).set(bearer(b.token)).expect(200);
    expect(found.body.data.id).toBe(a.body.data.id);
  });

  it('only the two participants can read or post in a conversation', async () => {
    const c = (await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, body: 'General question' }).expect(201)).body.data;
    const otherBuyer = await registerBuyer(t);
    const otherSeller = await registerSeller(t);
    for (const s of [otherBuyer, otherSeller]) {
      await t.http().get(api(`/conversations/${c.id}`)).set(bearer(s.token)).expect(404);
      await t.http().post(api(`/conversations/${c.id}/messages`)).set(bearer(s.token)).send({ body: 'Let me in' }).expect(404);
      await t.http().post(api(`/conversations/${c.id}/read`)).set(bearer(s.token)).expect(404);
      expect((await t.http().get(api('/conversations')).set(bearer(s.token))).body.data).toHaveLength(0);
    }
    await t.http().get(api(`/conversations/${c.id}`)).expect(401);
  });

  it('sellers cannot start threads, products must belong to the shop, and empty messages are refused', async () => {
    await t.http().post(api('/conversations')).set(bearer(seller.token)).send({ sellerId: seller.user.sellerId, body: 'Hi' }).expect(403);
    const other = await registerSeller(t);
    const theirs = await createListing(t, other);
    expect((await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, productId: theirs.id, body: 'Hi' }).expect(400)).body.error.code).toBe('PRODUCT_INVALID');
    await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, body: '   ' }).expect(400);
    await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, body: 'x'.repeat(2001) }).expect(400);
  });

  it('message bodies are stored as plain text', async () => {
    const res = await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, body: 'Hello\u0000 <script>alert(1)</script>' }).expect(201);
    const last = res.body.data.messages.at(-1).body;
    expect(last).toBe('Hello <script>alert(1)</script>'); // control chars stripped; markup is inert text, escaped by the client
  });

  it('refuses socket connections without a valid token and never leaks other users’ events', async () => {
    await expect(connect('not-a-token')).rejects.toThrow('TOKEN_INVALID');
    const eavesdropper = await connect((await registerBuyer(t)).token);
    const leaked: unknown[] = [];
    eavesdropper.onAny((event, payload) => leaked.push({ event, payload }));
    const c = (await t.http().post(api('/conversations')).set(bearer(buyer.token)).send({ sellerId: seller.user.sellerId, body: 'Private' }).expect(201)).body.data;
    await t.http().post(api(`/conversations/${c.id}/messages`)).set(bearer(seller.token)).send({ body: 'Private reply' }).expect(201);
    await new Promise((r) => setTimeout(r, 300));
    expect(leaked).toEqual([]);
  });

  it('notifications can be listed, marked read individually or all at once, and are private', async () => {
    const list = await t.http().get(api('/notifications')).set(bearer(seller.token)).expect(200);
    expect(list.body.meta.unread).toBeGreaterThan(0);
    const first = list.body.data[0];
    const intruder = await registerBuyer(t);
    await t.http().post(api(`/notifications/${first.id}/read`)).set(bearer(intruder.token)).expect(204);
    expect((await t.http().get(api('/notifications')).set(bearer(seller.token))).body.data[0].read).toBe(false);
    await t.http().post(api(`/notifications/${first.id}/read`)).set(bearer(seller.token)).expect(204);
    await t.http().post(api('/notifications/read-all')).set(bearer(seller.token)).send({}).expect(201);
    expect((await t.http().get(api('/notifications/unread-count')).set(bearer(seller.token))).body.data.unread).toBe(0);
  });

  it('respects notification preferences', async () => {
    const b = await registerBuyer(t);
    await t.http().patch(api('/users/me/notifications')).set(bearer(b.token)).send({ messages: false }).expect(200);
    const c = (await t.http().post(api('/conversations')).set(bearer(b.token)).send({ sellerId: seller.user.sellerId, body: 'Ping' }).expect(201)).body.data;
    await t.http().post(api(`/conversations/${c.id}/messages`)).set(bearer(seller.token)).send({ body: 'Pong' }).expect(201);
    expect((await t.http().get(api('/notifications')).set(bearer(b.token))).body.data.filter((n: { type: string }) => n.type === 'message')).toHaveLength(0);
  });
});
