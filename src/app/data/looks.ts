import { Look } from '../models/product';
import { photoUrl } from './images';

const hero = (key: Parameters<typeof photoUrl>[0]) => photoUrl(key, { w: 1200, h: 1500, q: 75 });

/** Curated outfits put together by our stylists from live listings. */
export const LOOKS: Look[] = [
  {
    slug: 'accra-weekend',
    title: 'Accra Weekend',
    subtitle: 'Easy layers for Osu brunch and beyond',
    description:
      'A breezy floral wrap, a woven basket bag and fresh sneakers — the outfit that takes you from brunch to sundowners without a change.',
    image: hero('dressFloralWrap'),
    productIds: ['reformation-floral-wrap', 'mango-wicker-basket-bag', 'veja-leather-low-tops', 'rayban-round-metal', 'mejuri-layered-crescent'],
  },
  {
    slug: 'sharp-and-tailored',
    title: 'Sharp & Tailored',
    subtitle: 'Wedding-guest ready for a fraction of retail',
    description:
      'A pressed navy suit, crisp double-cuff shirt and Goodyear-welted monk straps. Finish with a serviced automatic watch.',
    image: hero('suitNavy'),
    productIds: ['hugo-boss-navy-suit', 'tyrwhitt-double-cuff-shirt', 'loake-double-monk', 'seiko-automatic-diver', 'tommy-leather-belt'],
  },
  {
    slug: 'street-classics',
    title: 'Street Classics',
    subtitle: 'Heavyweight cotton and grails',
    description:
      'Oversized essentials, a heritage hoodie and the sneakers everyone wants. Streetwear that will outlast the trends.',
    image: hero('hoodieOrange'),
    productIds: ['champion-reverse-weave-hoodie', 'essentials-oversized-tee', 'levis-501-original', 'air-jordan-1-mid-shattered', 'ralph-lauren-washed-cap'],
  },
  {
    slug: 'vintage-denim-edit',
    title: 'The Vintage Denim Edit',
    subtitle: 'Faded, rigid and full of character',
    description:
      'Real 80s and 90s denim, hand-picked by Osu Vintage Vault. Double denim encouraged.',
    image: hero('denimStack'),
    productIds: ['levis-sherpa-trucker', 'lee-cord-collar-denim', 'levis-high-rise-mom-jeans', 'levis-cutoff-shorts', 'vintage-peace-skeleton-tee'],
  },
  {
    slug: 'after-dark',
    title: 'After Dark',
    subtitle: 'Statement pieces for the night',
    description:
      'Draped silhouettes, patent stilettos and a designer bag that says it all. Every piece authenticated or quality-checked.',
    image: hero('dressRedDrape'),
    productIds: ['karen-millen-draped-dress', 'louboutin-patent-stilettos', 'gucci-gg-marmont-camera', 'kjl-sapphire-drop-earrings'],
  },
  {
    slug: 'move-better',
    title: 'Move Better',
    subtitle: 'Pre-loved performance gear',
    description:
      'Activewear and trainers given a second run by Active Reloop — washed, checked for stretch and ready for the gym.',
    image: hero('fitnessClass'),
    productIds: ['lululemon-training-leggings', 'gymshark-sports-bra', 'nike-dri-fit-tank', 'nike-free-flyknit-red', 'nike-pegasus-black'],
  },
];

export function lookBySlug(slug: string): Look | undefined {
  return LOOKS.find((l) => l.slug === slug);
}
