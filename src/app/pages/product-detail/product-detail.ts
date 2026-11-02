import { Component, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CartService } from '../../services/cart.service';
import { Product, ProductService } from '../../services/product.service';
import { CommentsService, CommentItem } from '../../services/comments.service';
import { FormsModule } from '@angular/forms';
import { Observable, Subscription } from 'rxjs';

@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule],
  templateUrl: './product-detail.html',
  styleUrl: './product-detail.css',
})
export class ProductDetail implements OnDestroy {
  product: Product | null = null;
  comments$!: Observable<CommentItem[]>;
  newComment = '';

  private productId = '';
  private sub: Subscription;

  constructor(
    private route: ActivatedRoute,
    private cart: CartService,
    private products: ProductService,
    private commentsService: CommentsService,
  ) {
    this.sub = this.route.paramMap.subscribe((params) => {
      const id = params.get('id') || '';
      this.productId = id;
      this.product = this.products.findById(id);
      this.comments$ = this.commentsService.comments$(id);
    });
  }

  addToCart() {
    if (!this.product) return;
    this.cart.add({ id: this.product.id, title: this.product.title, price: this.product.price, image: this.product.image });
  }

  addComment() {
    const msg = this.newComment.trim();
    if (!msg) return;
    this.commentsService.add(this.productId, msg);
    this.newComment = '';
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }
}
