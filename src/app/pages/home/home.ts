import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { CartService } from '../../services/cart.service';
import { Product, ProductService } from '../../services/product.service';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, CommonModule],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home {
  products: Product[] = [];
  q = '';

  constructor(private cart: CartService, private productService: ProductService, private route: ActivatedRoute) {
    this.products = this.productService.getAll();
    this.route.queryParamMap.subscribe(params => {
      this.q = (params.get('q') || '').trim();
    });
  }

  get filteredProducts(): Product[] {
    const q = this.q.toLowerCase();
    if (!q) return this.products;
    return this.products.filter(p =>
      p.title.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  }

  addToCart(p: Product) {
    this.cart.add({ id: p.id, title: p.title, price: p.price, image: p.image });
  }
}
