import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import { AddressInfo } from 'node:net';

/** Boots the real application (all modules, guards, filters, pipes) on a random port. */
export async function createTestApp() {
  // Imported lazily so test/utils/env.ts has set the environment first.
  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/bootstrap');
  const { MailService } = await import('../../src/modules/mail/mail.service');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, bodyParser: false, logger: false });
  configureApp(app, AppModule.env);
  await app.listen(0);
  const port = (app.getHttpServer().address() as AddressInfo).port;
  const prisma = new PrismaClient();
  const mail = app.get(MailService);
  return { app, http: () => request(app.getHttpServer()), prisma, mail, url: `http://127.0.0.1:${port}`, close: async () => { await prisma.$disconnect(); await app.close(); } };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export const uid = () => randomUUID().slice(0, 8);
export const api = (path: string) => `/api/v1${path}`;
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export interface Session {
  token: string;
  cookie: string;
  user: { id: string; email: string; name: string; role: string; sellerId?: string };
  password: string;
}

function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith('taweh_rt='))?.split(';')[0] ?? '';
}

export async function registerBuyer(t: TestApp, overrides: Record<string, unknown> = {}): Promise<Session> {
  const password = 'TestPassword123';
  const res = await t.http().post(api('/auth/register')).send({ name: 'Test Buyer', email: `buyer-${uid()}@test.local`, password, role: 'buyer', ...overrides }).expect(201);
  return { token: res.body.data.accessToken, cookie: refreshCookie(res), user: res.body.data.user, password };
}

export async function registerSeller(t: TestApp, focus: 'fashion' | 'tech' = 'fashion'): Promise<Session> {
  const password = 'TestPassword123';
  const res = await t
    .http()
    .post(api('/auth/register'))
    .send({ name: 'Test Seller', email: `seller-${uid()}@test.local`, password, role: 'seller', shop: { name: `Shop ${uid()}`, location: 'Osu, Accra', specialty: 'Testing', focus } })
    .expect(201);
  return { token: res.body.data.accessToken, cookie: refreshCookie(res), user: res.body.data.user, password };
}

export async function login(t: TestApp, email: string, password: string): Promise<Session> {
  const res = await t.http().post(api('/auth/login')).send({ email, password }).expect(200);
  return { token: res.body.data.accessToken, cookie: refreshCookie(res), user: res.body.data.user, password };
}

export const loginAdmin = (t: TestApp) => login(t, 'admin@test.local', 'TestPassword123');

export async function testImage(color = '#c0ffee', size = 400): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 3, background: color } }).png().toBuffer();
}

export async function uploadImage(t: TestApp, seller: Session): Promise<string> {
  const res = await t.http().post(api('/uploads/product-images')).set(bearer(seller.token)).attach('files', await testImage(), 'photo.png').expect(201);
  return res.body.data[0].storageKey;
}

/** A valid fashion listing (women's dress, sizes S/M) unless overridden. */
export async function createListing(t: TestApp, seller: Session, overrides: Record<string, unknown> = {}) {
  const storageKey = await uploadImage(t, seller);
  const res = await t
    .http()
    .post(api('/products'))
    .set(bearer(seller.token))
    .send({
      title: `Floral Wrap Dress ${uid()}`,
      brand: 'Zara',
      department: 'women',
      category: 'dresses',
      description: 'A lovely floral wrap dress in great condition, perfect for summer.',
      condition: 'like-new',
      price: 150,
      sizeSystem: 'alpha',
      sizes: [{ label: 'S', stock: 2 }, { label: 'M', stock: 1 }],
      colors: ['Pink'],
      images: [{ storageKey }],
      ...overrides,
    });
  if (res.status !== 201) throw new Error(`createListing failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; price: number; sizes: { label: string; stock: number }[]; sellerId: string; title: string };
}

export async function addToCart(t: TestApp, buyer: Session, productId: string, size = 'S', qty = 1, color = 'Pink') {
  return t.http().post(api('/cart/items')).set(bearer(buyer.token)).send({ productId, size, color, qty });
}

export const address = { label: 'Home', fullName: 'Test Buyer', phone: '0241234567', region: 'Greater Accra', city: 'Osu', street: '12 Oxford Street' };

export function placeOrder(t: TestApp, buyer: Session, body: Record<string, unknown> = {}) {
  return t.http().post(api('/orders')).set(bearer(buyer.token)).send({ address, shippingMethod: 'standard', paymentMethod: 'cod', idempotencyKey: randomUUID(), ...body });
}

export async function stockOf(prisma: PrismaClient, productId: string, label: string): Promise<number> {
  return (await prisma.productVariant.findUniqueOrThrow({ where: { productId_label: { productId, label } } })).stock;
}

export type App = INestApplication;
