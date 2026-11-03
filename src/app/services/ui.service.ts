import { Injectable, signal } from '@angular/core';
import { SizeSystem } from '../models/product';

export interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
  action?: { label: string; link: string };
  image?: string;
}

/** App-wide overlays: quick view, size guide, mobile navigation and toasts. */
@Injectable({ providedIn: 'root' })
export class UiService {
  readonly quickViewId = signal<string | null>(null);
  readonly sizeGuide = signal<{ open: boolean; system?: SizeSystem }>({ open: false });
  readonly mobileNavOpen = signal(false);
  readonly toasts = signal<Toast[]>([]);
  private nextToast = 1;

  openQuickView(id: string): void {
    this.quickViewId.set(id);
  }

  closeQuickView(): void {
    this.quickViewId.set(null);
  }

  openSizeGuide(system?: SizeSystem): void {
    this.sizeGuide.set({ open: true, system });
  }

  closeSizeGuide(): void {
    this.sizeGuide.set({ open: false });
  }

  toast(message: string, opts: Partial<Omit<Toast, 'id' | 'message'>> = {}): void {
    const toast: Toast = { id: this.nextToast++, message, tone: opts.tone ?? 'success', ...opts };
    this.toasts.update((list) => [...list.slice(-2), toast]);
    setTimeout(() => this.dismiss(toast.id), opts.tone === 'error' ? 5000 : 3500);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
