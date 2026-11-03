import { computed, Injectable } from '@angular/core';
import { Seller } from '../models/product';
import { photoUrl } from '../data/images';
import { SELLERS } from '../data/sellers';
import { persistedSignal } from './storage';

export type ShopProfilePatch = Partial<Pick<Seller, 'name' | 'bio' | 'location' | 'specialty' | 'responseTime' | 'avatar'>>;

/** Seed shops plus shops created through seller registration, with profile edits applied. */
@Injectable({ providedIn: 'root' })
export class SellersService {
  private readonly created = persistedSignal<Seller[]>('shops', []);
  private readonly edits = persistedSignal<Record<string, ShopProfilePatch>>('shop_edits', {});

  readonly all = computed<Seller[]>(() =>
    [...SELLERS, ...this.created()].map((s) => ({ ...s, ...this.edits()[s.id] })),
  );
  private readonly byIdMap = computed(() => new Map(this.all().map((s) => [s.id, s])));

  byId(id: string | null | undefined): Seller | undefined {
    return id ? this.byIdMap().get(id) : undefined;
  }

  create(input: { name: string; owner: string; location: string; specialty: string; focus: 'fashion' | 'tech' }): Seller {
    const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shop';
    let id = base;
    for (let n = 2; this.byIdMap().has(id); n++) id = `${base}-${n}`;
    const seller: Seller = {
      id,
      name: input.name.trim(),
      owner: input.owner.trim(),
      avatar: '',
      banner: photoUrl(input.focus === 'tech' ? 'techFlatlay' : 'rackWhite', { w: 1600, h: 400, q: 70 }),
      location: input.location.trim(),
      bio: `Welcome to ${input.name.trim()}! New listings coming soon.`,
      specialty: input.specialty.trim(),
      rating: 0,
      sales: 0,
      joined: new Date().getFullYear(),
      responseTime: 'within a day',
      verified: false,
      focus: input.focus,
      custom: true,
    };
    this.created.update((list) => [...list, seller]);
    return seller;
  }

  update(id: string, patch: ShopProfilePatch): void {
    this.edits.update((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  }
}
