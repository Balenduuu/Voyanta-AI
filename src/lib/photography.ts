import collection from '../../collection.json';
import editorial from '../../editorial.json';
import kerala from '../../kerala.json';
import type { PlaceItem } from '../types/voyanta';

type Photo = { src: string; title: string; credit: string; license: string; source: string };
const photos: Record<string, Photo> = { ...collection, ...editorial };
const sets: Record<string, string[]> = {
  'osm:node/600348738': ['old', 'old-harbour'],
  'osm:way/842239023': ['marriott'],
  'osm:way/27916387': ['lake'],
  'osm:relation/15401924': ['tea-museum', 'tea-process'],
  'wikipedia:2104728': ['pookode', 'pookode-woods'],
  'wikipedia:14686322': ['hill-palace', 'hill-museum'],
  'osm:relation/8542670': ['periyar', 'periyar-shore'],
  'ja:1154927': ['westin'],
  'ja:3238420': ['hyotei-kaiseki', 'hyotei-breakfast', 'hyotei-egg'],
  'osm:way/269438455': ['funatsuru'],
};
const kyoto = [
  {
    external_id: 'ja:1154927',
    name: 'The Westin Miyako Kyoto',
    category: 'hotel',
    latitude: 35.00888889,
    longitude: 135.78777778,
  },
  {
    external_id: 'ja:3238420',
    name: 'Hyotei',
    category: 'restaurant',
    latitude: 35.01136111,
    longitude: 135.7865,
  },
  {
    external_id: 'osm:way/269438455',
    name: 'Funatsuru Kyoto Kamogawa Resort',
    category: 'restaurant',
    latitude: 34.9992428,
    longitude: 135.7686843,
  },
].map((p) => ({
  ...p,
  city: 'Kyoto',
  primary_provider: p.external_id.startsWith('osm:') ? 'openstreetmap' : 'wikipedia',
}));
const references = new Map([...kerala.places, ...kyoto].map((row) => [row.external_id, row]));
const norm = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function matchedPhotos(p: PlaceItem) {
  const r = references.get(p.externalId);
  if (
    p.discoverySource === 'provider' ||
    !p.isVerified ||
    !r ||
    r.primary_provider !== p.primaryProvider ||
    p.category !== r.category ||
    norm(p.name) !== norm(r.name) ||
    norm(p.city || '') !== norm(r.city) ||
    Math.abs(p.latitude - r.latitude) > 0.0005 ||
    Math.abs(p.longitude - r.longitude) > 0.0005
  )
    return [];
  return (sets[p.externalId] || []).map((key) => photos[key]);
}
export function illustrated(p: PlaceItem): PlaceItem {
  if (photoUrl(p.imageUrl)) return p;
  const photo = matchedPhotos(p)[0];
  return photo
    ? {
        ...p,
        imageUrl: photo.src,
        imageCredit: photo.credit,
        imageLicense: photo.license,
        photoSource: photo.source,
      }
    : p;
}

// Only use local assets, the existing provider proxy and Wikimedia media.
// Explicitly reject non-photographic lead images such as locator maps and logos.
export function photoUrl(url?: string | null) {
  if (!url) return '';
  try {
    const path = decodeURIComponent(url).replaceAll('_', ' ');
    if (
      /(?:\b(?:map|maps|locator|logo|flag|diagram|coat of arms|icon|seal|route|plan|chart|screenshot|pictogram|collage)\b|\.svg|\.pdf|[\\]|\.\.\/)/i.test(
        path,
      )
    )
      return '';
    if (/^\/travel\/[\w./ ()-]+\.(?:jpg|jpeg|webp|png)$/i.test(path)) return url;
    if (url.startsWith('/api/places/google-photo?name=')) return url;
    const u = new URL(url);
    if (
      u.protocol === 'https:' &&
      ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(u.hostname) &&
      /^\/wikipedia\/commons\//.test(u.pathname) &&
      /\.(jpe?g|webp|png)$/i.test(u.pathname)
    )
      return url;
  } catch {
    /* Invalid or incomplete provider URL. */
  }
  return '';
}
