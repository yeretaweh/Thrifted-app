import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Home } from './home';

describe('Home', () => {
  let fixture: ComponentFixture<Home>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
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
