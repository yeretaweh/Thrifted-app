import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

export interface CartItem {
  id: string;
  title: string;
  price: number;
  qty: number;
  image?: string;
}

@Injectable({ providedIn: 'root' })
export class CartService {
  private items: CartItem[] = [];
  private items$ = new BehaviorSubject<CartItem[]>([]);

  get cart() {
    return this.items$.asObservable();
  }

  add(item: Omit<CartItem, 'qty'>) {
    const existing = this.items.find((i) => i.id === item.id);
    if (existing) {
      existing.qty += 1;
    } else {
      this.items.push({ ...item, qty: 1 });
    }
    this.items$.next(this.items.slice());
  }

  remove(id: string) {
    this.items = this.items.filter((i) => i.id !== id);
    this.items$.next(this.items.slice());
  }

  changeQty(id: string, qty: number) {
    const it = this.items.find((i) => i.id === id);
    if (!it) return;
    it.qty = Math.max(1, qty);
    this.items$.next(this.items.slice());
  }

  clear() {
    this.items = [];
    this.items$.next(this.items.slice());
  }
}
