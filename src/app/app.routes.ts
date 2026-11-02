import { Routes } from '@angular/router';
import { Home } from './pages/home/home';
import { Cart } from './pages/cart/cart';
import { Sale } from './pages/sale/sale';
import { About } from './pages/about/about';
import { Login } from './pages/auth/login';
import { Register } from './pages/auth/register';
import { ProductDetail } from './pages/product-detail/product-detail';

export const routes: Routes = [
    {
        path: '',
        redirectTo: 'products',
        pathMatch: 'full'
    },
    {
        path: 'products',
        component: Home
    },
    {
        path: 'products/:id',
        component: ProductDetail
    },
    {
        path: 'login',
        component: Login
    },
    {
        path: 'register',
        component: Register
    },
    {
        path: 'about',
        component: About
    },
    {
        path: 'cart',
        component: Cart


    },
    {
        path:"sale",
        component: Sale
    },
    {
        path: '**',
        redirectTo: 'products'
    }
];
