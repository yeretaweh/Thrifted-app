
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CartService, CartItem } from '../../services/cart.service';
import { OnInit } from '@angular/core';
import { Observable } from 'rxjs';

@Component({
  selector: 'app-cart',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './cart.html',
  styleUrl: './cart.css',
})
export class Cart implements OnInit {
  cart$!: Observable<CartItem[]>;

  constructor(private cartService: CartService) {}

  ngOnInit(): void {
    this.cart$ = this.cartService.cart;
  }

  remove(id: string) {
    this.cartService.remove(id);
  }

  changeQty(id: string, qty: number) {
    this.cartService.changeQty(id, qty);
  }

  total(items: { price: number; qty: number }[] = []) {
    return items.reduce((s, i) => s + i.price * i.qty, 0).toFixed(2);
  }
}
