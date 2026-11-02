import { Injectable } from '@angular/core';

export interface Product {
  id: string;
  title: string;
  price: number;
  category: string;
  image?: string;
}

@Injectable({ providedIn: 'root' })
export class ProductService {
  private products: Product[] = [
    { id: 'dress-1', title: 'Summer Floral Dress', price: 29.99, category: "Women's Dress", image: '/images/dress.jpeg' },
    { id: 'shoes-1', title: 'Classic Sneakers', price: 49.0, category: 'Shoes', image: '/images/sneaker.jpeg' },
    { id: 'bag-1', title: 'Leather Crossbody', price: 59.0, category: 'Bags', image: '/images/bag.jpeg' },
    { id: 'watch-1', title: 'Minimalist Watch', price: 35.0, category: 'Accessories', image: '/images/watch.jpeg' }
  ];

  getAll() {
    return this.products.slice();
  }

  findById(id: string) {
    return this.products.find(p => p.id === id) || null;
  }
}
