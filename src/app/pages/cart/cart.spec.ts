import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HttpTestingController } from '@angular/common/http/testing';
import { flushStartup, provideApiTesting } from '../../../testing/api-testing';

import { Cart } from './cart';

describe('Cart', () => {
  let fixture: ComponentFixture<Cart>;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Cart],
      providers: [provideRouter([]), ...provideApiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Cart);
    flushStartup(TestBed.inject(HttpTestingController));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
  });

  it('shows the empty state when the bag is empty', () => {
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Your bag is empty');
  });
});
