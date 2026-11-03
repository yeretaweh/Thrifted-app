import { Product, Review } from '../models/product';

/** Small deterministic PRNG so seeded reviews are identical on every load. */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const AUTHORS = [
  'Esi A.', 'Kwabena O.', 'Adjoa M.', 'Selorm K.', 'Afia B.', 'Kojo D.', 'Naa T.', 'Elikem F.',
  'Yaa S.', 'Mawuli G.', 'Dede A.', 'Fiifi Q.', 'Akua N.', 'Edem H.', 'Abla P.', 'Kweku Y.',
];

const FIVE = [
  ['Exactly as described', 'Condition was spot on and it arrived well packaged. Will definitely buy from this seller again.'],
  ['Looks brand new', "Honestly can't tell this is pre-loved. Fits true to size and the quality is amazing for the price."],
  ['Great find!', 'Been looking for this for ages. Fast delivery to Accra and the seller answered all my questions.'],
  ['Love it', 'Even better in person than the photos. Clean, fresh and ready to wear.'],
  ['Perfect fit', 'Used the size guide and it fits perfectly. The measurements in the listing were accurate.'],
];
const FOUR = [
  ['Very happy', 'Really good condition, just a tiny bit of wear that was mentioned in the listing. Good value.'],
  ['Good quality', 'Nice piece, delivery took an extra day but the seller kept me updated.'],
  ['Nice, runs slightly big', 'Lovely item. I would size down if you are between sizes.'],
];
const THREE = [
  ['Decent', 'It is fine, a little more worn than I expected but still wearable. Seller was helpful.'],
];

const TECH_FIVE = [
  ['Works perfectly', 'Tested everything as soon as it arrived — works like new. Battery and screen exactly as described.'],
  ['Great value', 'Saved a lot compared to buying new and you honestly cannot tell. The warranty gave me peace of mind.'],
  ['Fast and genuine', 'Seller answered all my questions and delivery to Accra was quick. Genuine product, well packaged.'],
  ['Exactly as listed', 'Condition grade was accurate and all accessories in the box were included.'],
];
const TECH_FOUR = [
  ['Very good', 'Works well. A couple of tiny marks that were mentioned in the listing.'],
  ['Happy with it', 'Good condition, setup was easy. Took an extra day to deliver but the seller kept me updated.'],
];
const TECH_THREE = [['Okay', 'Works fine, though the battery is a little weaker than I hoped. Seller was responsive.']];

const DAY = 86_400_000;

export function seedReviews(product: Product, now = Date.now()): Review[] {
  const rand = rng(product.id);
  // More popular items naturally have more reviews.
  const count = Math.floor((product.popularity / 100) * 7 * rand() + (product.popularity > 70 ? 2 : 0));
  const reviews: Review[] = [];
  const sizes = product.sizes.map((s) => s.label);
  for (let i = 0; i < count; i++) {
    const roll = rand();
    const rating = roll > 0.35 ? 5 : roll > 0.08 ? 4 : 3;
    const tech = product.department === 'tech';
    const pool = rating === 5 ? (tech ? TECH_FIVE : FIVE) : rating === 4 ? (tech ? TECH_FOUR : FOUR) : tech ? TECH_THREE : THREE;
    const [title, body] = pool[Math.floor(rand() * pool.length)];
    reviews.push({
      id: `${product.id}-seed-${i}`,
      productId: product.id,
      author: AUTHORS[Math.floor(rand() * AUTHORS.length)],
      rating,
      title,
      body,
      size: product.sizeSystem === 'one-size' ? undefined : sizes[Math.floor(rand() * sizes.length)],
      createdAt: new Date(now - Math.floor(rand() * 180 + 1) * DAY),
      verified: rand() > 0.15,
    });
  }
  return reviews.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
