import { Routes } from '@angular/router';
import { Storefront } from './pages/storefront/storefront';
import { Studio } from './pages/studio/studio';

export const routes: Routes = [
  { path: '', component: Storefront, title: 'Thrifted · Independent shops' },
  { path: 'studio', component: Studio, title: 'Thrifted · Seller Studio' },
  { path: '**', redirectTo: '' },
];
