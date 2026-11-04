import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, Role } from './auth.service';
import { UiService } from './ui.service';

/** Where each role lands after signing in. */
export const HOME_FOR: Record<Role, string> = { buyer: '/account', seller: '/seller-hub', admin: '/admin' };

const AREA: Record<Role, string> = { buyer: 'buyer accounts', seller: 'seller accounts', admin: 'administrators' };

/** Sends signed-out visitors to login, then back to where they were going. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return auth.isLoggedIn() ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** Restricts a route to one role; other roles are sent to their own dashboard. The API enforces the same rule. */
export function roleGuard(role: Role): CanActivateFn {
  return async (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const ui = inject(UiService);
    await auth.ready;
    if (!auth.isLoggedIn()) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    if (auth.role() === role) return true;
    ui.toast(`That area is for ${AREA[role]}.`, { tone: 'error' });
    return router.createUrlTree([HOME_FOR[auth.role()!]]);
  };
}

/** Login/register pages make no sense when already signed in. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return auth.isLoggedIn() ? router.createUrlTree([HOME_FOR[auth.role()!]]) : true;
};

/** Checkout needs a buyer account: orders, payments and delivery tracking belong to one. */
export const checkoutGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const ui = inject(UiService);
  await auth.ready;
  if (!auth.isLoggedIn()) {
    ui.toast('Sign in or create an account to check out — your bag comes with you.', { tone: 'info' });
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  if (auth.role() === 'buyer') return true;
  ui.toast('Only buyer accounts can place orders. Sign in with a buyer account to shop.', { tone: 'error' });
  return router.createUrlTree([HOME_FOR[auth.role()!]]);
};
