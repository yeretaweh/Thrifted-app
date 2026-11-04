import { Routes } from '@angular/router';
import { authGuard, checkoutGuard, guestGuard, roleGuard } from './services/auth.guard';

const shop = () => import('./pages/shop/shop').then((m) => m.Shop);
const account = () => import('./pages/account/account-sections');
const sellerHub = () => import('./pages/seller-hub/seller-sections');

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.Home), title: 'Taweh Shops — Pre-loved Fashion & Tech Marketplace' },
  { path: 'shop', loadComponent: shop },
  { path: 'shop/:dept', loadComponent: shop },
  { path: 'shop/:dept/:category', loadComponent: shop },
  { path: 'shop/:dept/:category/:sub', loadComponent: shop },
  { path: 'collections/:collection', loadComponent: shop },
  // Older links pointed at /products for the catalogue and /sale for deals.
  { path: 'products', pathMatch: 'full', redirectTo: 'shop' },
  { path: 'sale', redirectTo: 'collections/deals' },
  { path: 'tech', redirectTo: 'shop/tech' },
  { path: 'products/:id', loadComponent: () => import('./pages/product-detail/product-detail').then((m) => m.ProductDetail) },
  { path: 'sellers', loadComponent: () => import('./pages/seller/sellers').then((m) => m.Sellers), title: 'Our sellers | Taweh Shops' },
  { path: 'sellers/:id', loadComponent: () => import('./pages/seller/seller').then((m) => m.SellerProfile) },
  { path: 'looks', loadComponent: () => import('./pages/looks/looks').then((m) => m.Looks), title: 'Style looks | Taweh Shops' },
  { path: 'looks/:slug', loadComponent: () => import('./pages/looks/look-detail').then((m) => m.LookDetail) },
  { path: 'wishlist', loadComponent: () => import('./pages/wishlist/wishlist').then((m) => m.Wishlist), title: 'Wishlist | Taweh Shops' },
  { path: 'cart', loadComponent: () => import('./pages/cart/cart').then((m) => m.Cart), title: 'Your bag | Taweh Shops' },
  { path: 'checkout', canActivate: [checkoutGuard], loadComponent: () => import('./pages/checkout/checkout').then((m) => m.Checkout), title: 'Checkout | Taweh Shops' },
  // Payment providers send shoppers back here; the page verifies the payment with the API.
  { path: 'checkout/complete', canActivate: [roleGuard('buyer')], loadComponent: () => import('./pages/checkout/order-confirmation').then((m) => m.OrderConfirmation), title: 'Payment | Taweh Shops' },
  { path: 'orders/:id', canActivate: [roleGuard('buyer')], loadComponent: () => import('./pages/checkout/order-confirmation').then((m) => m.OrderConfirmation), title: 'Your order | Taweh Shops' },

  // Authentication
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/auth/login').then((m) => m.Login), title: 'Sign in | Taweh Shops' },
  { path: 'register', canActivate: [guestGuard], loadComponent: () => import('./pages/auth/register').then((m) => m.Register), title: 'Create account | Taweh Shops' },
  { path: 'forgot-password', canActivate: [guestGuard], loadComponent: () => import('./pages/auth/password-reset').then((m) => m.PasswordReset), title: 'Reset password | Taweh Shops' },
  { path: 'verify-email', loadComponent: () => import('./pages/auth/verify-email').then((m) => m.VerifyEmail), title: 'Confirm your email | Taweh Shops' },

  // Buyer portal
  {
    path: 'account',
    canActivate: [roleGuard('buyer')],
    loadComponent: () => import('./pages/account/account-shell').then((m) => m.AccountShell),
    children: [
      { path: '', loadComponent: () => import('./pages/account/account-overview').then((m) => m.AccountOverview), title: 'My account | Taweh Shops' },
      { path: 'profile', loadComponent: () => account().then((m) => m.AccountProfile), title: 'Profile | Taweh Shops' },
      { path: 'orders', loadComponent: () => import('./pages/account/account-orders').then((m) => m.AccountOrders), title: 'My orders | Taweh Shops' },
      { path: 'orders/:id', loadComponent: () => import('./pages/account/account-order-detail').then((m) => m.AccountOrderDetail), title: 'Order details | Taweh Shops' },
      { path: 'wishlist', loadComponent: () => import('./pages/account/account-wishlist').then((m) => m.AccountWishlist), title: 'Wishlist | Taweh Shops' },
      { path: 'cart', loadComponent: () => account().then((m) => m.AccountCart), title: 'Shopping bag | Taweh Shops' },
      { path: 'messages', loadComponent: () => account().then((m) => m.AccountMessages), title: 'Messages | Taweh Shops' },
      { path: 'messages/:id', loadComponent: () => account().then((m) => m.AccountMessages), title: 'Messages | Taweh Shops' },
      { path: 'notifications', loadComponent: () => account().then((m) => m.AccountNotifications), title: 'Notifications | Taweh Shops' },
      { path: 'settings', loadComponent: () => account().then((m) => m.AccountSettingsPage), title: 'Settings | Taweh Shops' },
    ],
  },

  // Seller portal
  {
    path: 'seller-hub',
    canActivate: [roleGuard('seller')],
    loadComponent: () => import('./pages/seller-hub/seller-hub-shell').then((m) => m.SellerHubShell),
    children: [
      { path: '', loadComponent: () => import('./pages/seller-hub/seller-overview').then((m) => m.SellerOverview), title: 'Seller Hub | Taweh Shops' },
      { path: 'orders', loadComponent: () => import('./pages/seller-hub/seller-orders').then((m) => m.SellerOrders), title: 'Orders | Seller Hub' },
      { path: 'listings', loadComponent: () => import('./pages/seller-hub/seller-listings').then((m) => m.SellerListings), title: 'Listings | Seller Hub' },
      { path: 'listings/new', loadComponent: () => import('./pages/seller-hub/listing-form').then((m) => m.ListingForm), title: 'New listing | Seller Hub' },
      { path: 'messages', loadComponent: () => sellerHub().then((m) => m.SellerMessages), title: 'Messages | Seller Hub' },
      { path: 'messages/:id', loadComponent: () => sellerHub().then((m) => m.SellerMessages), title: 'Messages | Seller Hub' },
      { path: 'notifications', loadComponent: () => account().then((m) => m.AccountNotifications), title: 'Notifications | Seller Hub' },
      { path: 'shop', loadComponent: () => sellerHub().then((m) => m.SellerShop), title: 'Shop profile | Seller Hub' },
      { path: 'account', loadComponent: () => sellerHub().then((m) => m.SellerAccount), title: 'Account | Seller Hub' },
      { path: 'settings', loadComponent: () => sellerHub().then((m) => m.SellerSettings), title: 'Settings | Seller Hub' },
    ],
  },

  // Marketplace administration
  {
    path: 'admin',
    canActivate: [roleGuard('admin')],
    loadComponent: () => import('./pages/admin/admin-shell').then((m) => m.AdminShell),
    children: [
      { path: '', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminOverview), title: 'Admin | Taweh Shops' },
      { path: 'users', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminUsers), title: 'Users | Admin' },
      { path: 'listings', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminListings), title: 'Listings | Admin' },
      { path: 'orders', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminOrders), title: 'Orders | Admin' },
      { path: 'payments', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminPayments), title: 'Payments | Admin' },
      { path: 'reports', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminReports), title: 'Reports | Admin' },
      { path: 'promotions', loadComponent: () => import('./pages/admin/admin-sections').then((m) => m.AdminPromotions), title: 'Promotions | Admin' },
    ],
  },

  { path: 'about', loadComponent: () => import('./pages/about/about').then((m) => m.About), title: 'About us | Taweh Shops' },
  { path: 'help/:topic', loadComponent: () => import('./pages/help/help').then((m) => m.Help) },
  { path: '**', loadComponent: () => import('./pages/not-found/not-found').then((m) => m.NotFound), title: 'Page not found | Taweh Shops' },
];
