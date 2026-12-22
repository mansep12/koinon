import raw from '../../brand.json';

/** The product's display name and tagline. `brand.json` at the repo root is the only source. */
export const brand: { name: string; tagline: { es: string; en: string } } = raw;
