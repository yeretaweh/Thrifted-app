import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Cart } from './cart';

describe('Cart', () => {
  let fixture: ComponentFixture<Cart>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Cart],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Cart);
    fixture.detectChanges();
  });

  it('shows the empty state when the bag is empty', () => {
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Your bag is empty');
  });
});
