import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, Role } from './auth.service';
import { UiService } from './ui.service';

/** Where each role lands after signing in. */
export const HOME_FOR: Record<Role, string> = { buyer: '/account', seller: '/seller-hub' };

/** Sends signed-out visitors to login, then back to where they were going. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? true : inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** Restricts a route to one role; the other role is sent to its own dashboard. */
export function roleGuard(role: Role): CanActivateFn {
  return (route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    if (!auth.isLoggedIn()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    if (auth.role() === role) return true;
    inject(UiService).toast(role === 'seller' ? 'That area is for seller accounts.' : 'That area is for buyer accounts.', { tone: 'error' });
    return router.createUrlTree([HOME_FOR[auth.role()!]]);
  };
}

/** Login/register pages make no sense when already signed in. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? inject(Router).createUrlTree([HOME_FOR[auth.role()!]]) : true;
};

/** Guests and buyers can check out; seller accounts can't buy. */
export const checkoutGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (auth.role() !== 'seller') return true;
  inject(UiService).toast('Seller accounts can’t place orders. Sign in with a buyer account to shop.', { tone: 'error' });
  return inject(Router).createUrlTree(['/seller-hub']);
};
