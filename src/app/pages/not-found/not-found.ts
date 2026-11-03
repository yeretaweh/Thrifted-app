import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SearchBar } from '../../components/search-bar/search-bar';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink, SearchBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page py-24 text-center">
      <p class="eyebrow">Error 404</p>
      <h1 class="heading-display mt-3 text-6xl">This page has been thrifted</h1>
      <p class="mx-auto mt-4 max-w-md text-neutral-600">Someone got here before you — or the link is broken. Try searching for what you need.</p>
      <app-search-bar class="mx-auto mt-8 max-w-md text-left" />
      <div class="mt-8 flex flex-wrap justify-center gap-3">
        <a routerLink="/" class="btn-primary">Go to homepage</a>
        <a routerLink="/collections/new-arrivals" class="btn-outline">See new arrivals</a>
      </div>
    </section>
  `,
})
export class NotFound {}
