import { Component, computed, input } from '@angular/core';
import { Motif } from '../core/models';

/** Product visual: a real photo when one exists, otherwise a crafted illustration. */
@Component({
  selector: 'app-product-art',
  template: `
    @if (image()) {
      <img [src]="image()" [alt]="name()" loading="lazy" class="art-photo" />
    } @else {
      <svg class="art-svg" viewBox="0 0 200 250" role="img" [attr.aria-label]="name()" preserveAspectRatio="xMidYMid slice">
        <rect width="200" height="250" [attr.fill]="bg()" />
        <circle cx="160" cy="40" r="54" [attr.fill]="mid()" opacity="0.18" />
        <circle cx="30" cy="220" r="40" [attr.fill]="mid()" opacity="0.12" />
        <path d="M20 206 H180" [attr.stroke]="mid()" stroke-width="1" opacity="0.35" />
        <g [attr.fill]="main()" [attr.stroke]="mid()" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
          @switch (motif()) {
            @case ('jacket') {
              <path d="M70 52 L48 66 L34 150 L56 156 L62 112 L62 196 L138 196 L138 112 L144 156 L166 150 L152 66 L130 52 Z" />
              <path d="M70 52 L100 92 L130 52 L118 46 L100 70 L82 46 Z" [attr.fill]="bg()" />
              <path d="M100 92 V196" fill="none" />
              <path d="M70 150 H88 M112 150 H130" fill="none" />
            }
            @case ('dress') {
              <path d="M78 50 C86 64 114 64 122 50 L132 70 L124 104 L150 200 L50 200 L76 104 L68 70 Z" />
              <path d="M78 50 C74 40 80 34 84 40 M122 50 C126 40 120 34 116 40" fill="none" />
              <path d="M76 104 H124" fill="none" opacity="0.6" />
            }
            @case ('denim') {
              <path d="M64 46 H136 L142 200 H110 L100 110 L90 200 H58 Z" />
              <path d="M64 66 H136" fill="none" />
              <path d="M100 66 V104" fill="none" opacity="0.6" />
            }
            @case ('knit') {
              <path d="M72 54 L46 70 L36 146 L58 152 L64 116 L64 194 L136 194 L136 116 L142 152 L164 146 L154 70 L128 54 C118 70 82 70 72 54 Z" />
              <path d="M76 90 H124 M76 110 H124 M76 130 H124 M76 150 H124 M76 170 H124" fill="none" opacity="0.35" />
              <path d="M100 72 V194" fill="none" />
            }
            @case ('sneaker') {
              <path d="M36 160 C36 130 52 112 70 104 L92 84 C100 78 112 82 114 92 L120 112 C136 118 160 124 168 142 C172 152 170 166 160 170 L48 172 C40 172 36 168 36 160 Z" />
              <path d="M34 172 H168 L166 186 H38 Z" [attr.fill]="bg()" />
              <path d="M84 112 L104 124 M92 104 L112 116 M78 122 L96 132" fill="none" />
            }
            @case ('bag') {
              <path d="M46 92 H154 L164 198 H36 Z" />
              <path d="M72 92 C72 52 128 52 128 92" fill="none" stroke-width="5" />
              <path d="M46 118 H154" fill="none" opacity="0.5" />
            }
            @case ('watch') {
              <path d="M82 22 H118 L114 84 H86 Z M86 166 H114 L118 228 H82 Z" [attr.fill]="mid()" />
              <circle cx="100" cy="125" r="44" [attr.fill]="bg()" stroke-width="5" />
              <circle cx="100" cy="125" r="36" fill="none" opacity="0.5" />
              <path d="M100 125 V100 M100 125 L118 134" fill="none" stroke-width="3" />
              <path d="M146 118 H152 V132 H146" />
            }
            @case ('lamp') {
              <path d="M66 60 H134 L150 118 H50 Z" />
              <path d="M96 118 H104 V176 H96 Z" />
              <path d="M74 176 H126 L132 196 H68 Z" [attr.fill]="mid()" />
            }
            @case ('scarf') {
              <path d="M50 60 H150 V150 C150 170 50 170 50 150 Z" />
              <path d="M50 100 H150 M50 130 H150 M90 60 V160 M120 60 V160" fill="none" opacity="0.4" />
              <path d="M56 164 V196 M70 166 V200 M84 167 V194 M116 167 V198 M130 166 V192 M144 164 V200" fill="none" />
            }
            @default {
              <path d="M74 52 L46 68 L58 104 L70 98 L70 196 L130 196 L130 98 L142 104 L154 68 L126 52 C118 66 82 66 74 52 Z" />
              <path d="M86 56 C90 66 110 66 114 56" fill="none" [attr.stroke]="bg()" />
            }
          }
        </g>
      </svg>
    }
  `,
  styles: `
    :host { display: block; width: 100%; height: 100%; }
    .art-photo, .art-svg { width: 100%; height: 100%; object-fit: cover; display: block; }
  `,
})
export class ProductArt {
  readonly name = input('');
  readonly image = input<string | null>(null);
  readonly motif = input<Motif>('shirt');
  readonly palette = input<[string, string, string]>(['#c8a27a', '#8c6239', '#f6efe6']);

  readonly main = computed(() => this.palette()[0]);
  readonly mid = computed(() => this.palette()[1]);
  readonly bg = computed(() => this.palette()[2]);
}
