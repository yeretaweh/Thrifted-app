import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HttpTestingController } from '@angular/common/http/testing';
import { flushStartup, product, provideApiTesting, seller } from '../../../testing/api-testing';

import { Home } from './home';

describe('Home', () => {
  let fixture: ComponentFixture<Home>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [provideRouter([]), ...provideApiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
    const day = 86_400_000;
    flushStartup(TestBed.inject(HttpTestingController), {
      products: [
        product({ id: 'trend', popularity: 95 }),
        product({ id: 'fresh', listedAt: new Date(Date.now() - day).toISOString() }),
        product({ id: 'deal', price: 80, originalPrice: 160 }),
        product({ id: 'w', department: 'women', category: 'dresses' }),
      ],
      sellers: [seller()],
    });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
  });

  it('renders the main homepage sections', () => {
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    for (const heading of ['Trending now', 'Popular categories', 'Just landed', 'Shop the look', 'Biggest markdowns', 'Meet our top sellers']) {
      expect(text).toContain(heading);
    }
  });

  it('shows Men and Women department sections', () => {
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a[href="/shop/women"], a[href="/shop/men"]'));
    expect(links.length).toBeGreaterThanOrEqual(2);
  });
});
