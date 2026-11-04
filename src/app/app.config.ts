import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding, withRouterConfig } from '@angular/router';

import { routes } from './app.routes';
import { authInterceptor } from './core/api';
import { AuthService } from './services/auth.service';
import { ProductService } from './services/product.service';
import { SellersService } from './services/sellers.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideRouter(routes, withComponentInputBinding(), withRouterConfig({ paramsInheritanceStrategy: "always" })),
    // Restore the session and load the catalogue before the first route renders.
    provideAppInitializer(() => {
      const auth = inject(AuthService);
      const products = inject(ProductService);
      const sellers = inject(SellersService);
      return Promise.all([auth.ready, products.ready, sellers.ready]).then(() => undefined);
    }),
  ],
};
