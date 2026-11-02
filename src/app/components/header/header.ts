import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs/operators';
import { CartService } from '../../services/cart.service';
import { OnInit } from '@angular/core';
import { Observable } from 'rxjs';
import { AuthService, User } from '../../services/auth.service';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule],
  templateUrl: './header.html',
  styleUrl: './header.css'
})
export class Header implements OnInit {
  cartCount$!: Observable<number>;
  user$!: Observable<User | null>;
  q = '';

  constructor(private cart: CartService, private auth: AuthService, private router: Router, private route: ActivatedRoute) {}

  ngOnInit(): void {
    this.cartCount$ = this.cart.cart.pipe(
      map(items => items.reduce((s, i) => s + i.qty, 0))
    );
    this.user$ = this.auth.user$;
    this.route.queryParamMap.subscribe(params => {
      this.q = (params.get('q') || '').trim();
    });
  }

  logout() {
    this.auth.logout();
  }

  onSearch() {
    this.router.navigate(['/products'], {
      queryParams: { q: this.q || null },
      queryParamsHandling: 'merge'
    });
  }
}
