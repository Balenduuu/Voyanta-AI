import { useEffect, useState, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import type { DestinationItem, PlaceItem } from '../types/voyanta';
import { PlaceCard } from './PlaceCard';

export function LoadMore({ shown, total, more }: { shown: number; total: number; more: () => void }) {
  if (shown >= total) return null;
  return (
    <div className="flex flex-col items-center gap-2 py-6">
      <button
        type="button"
        onClick={more}
        className="inline-flex items-center gap-2 rounded-full bg-teal-800 px-6 py-3 text-sm font-semibold text-white transition hover:bg-teal-900"
      >
        Load More <ChevronDown size={16} aria-hidden />
      </button>
      <span role="status" className="text-xs text-slate-500">
        {shown} of {total} shown
      </span>
    </div>
  );
}

export function DiscoveryGrid({ places }: { places: PlaceItem[] }) {
  const [shown, show] = useState(6);
  return (
    <>
      <div className="venue-grid">
        {places.slice(0, shown).map((place, position) => (
          <PlaceCard position={position} key={place.id} place={place} />
        ))}
      </div>
      <LoadMore shown={shown} total={places.length} more={() => show((n) => n + 6)} />
    </>
  );
}

const sections = [
  { title: 'Nearby attractions', types: ['attraction', 'viewpoint'] },
  { title: 'Places to stay', types: ['hotel', 'resort', 'homestay'] },
  { title: 'Restaurants', types: ['restaurant', 'food'] },
  { title: 'Cafés', types: ['cafe'] },
  { title: 'Local experiences', types: ['experience'] },
  { title: 'More nearby', types: [] },
];

export function NearbySections({ places }: { places: PlaceItem[] }) {
  const headings = useRef(new Map<string, HTMLHeadingElement>());
  const groups = sections
    .map(({ title, types }) => ({
      title,
      rows: places
        .filter((p) =>
          types.length ? types.includes(p.category) : !sections.some((s) => s.types.includes(p.category)),
        )
        .slice(0, 12),
    }))
    .filter(({ rows }) => rows.length);
  if (!groups.length) return null;
  return (
    <div className="nearby-sections">
      {groups.length > 1 && (
        <nav aria-label="Jump to nearby places">
          {groups.map(({ title }) => (
            <button
              key={title}
              type="button"
              onClick={() => {
                const target = headings.current.get(title);
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: 'start' });
              }}
            >
              {title}
            </button>
          ))}
        </nav>
      )}
      {groups.map(({ title, rows }) => (
        <section key={title} aria-label={title} className="space-y-4">
          <div className="discovery-title">
            <h2
              ref={(node) => {
                if (node) headings.current.set(title, node);
                else headings.current.delete(title);
              }}
              tabIndex={-1}
            >
              {title}
            </h2>
            <span>{rows.length} nearby</span>
          </div>
          <DiscoveryGrid places={rows} />
        </section>
      ))}
    </div>
  );
}

export function NearbyPlaces({ city }: { city: DestinationItem }) {
  const [items, setItems] = useState<PlaceItem[]>([]);
  const [message, setMessage] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      lat: String(city.latitude),
      lon: String(city.longitude),
      category: 'all',
      limit: '60',
    });
    setMessage('');
    setItems([]);
    fetch('/api/places/search?' + params, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        const nearby = (data.places as PlaceItem[]).filter(
          (p) =>
            p.externalId !== city.externalId && !(p.name === city.name && (p.distanceKm ?? Infinity) < 0.2),
        );
        setItems(nearby);
        if (!nearby.length) setMessage(data.message || 'No nearby places were found.');
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage('Nearby places are unavailable right now.');
      });
    return () => controller.abort();
  }, [city, attempt]);
  return (
    <section className="mt-8 space-y-4" aria-label="Nearby places">
      <div className="discovery-title">
        <h2>Explore near {city.name}</h2>
      </div>
      {items.length ? (
        <NearbySections places={items} />
      ) : (
        <p role="status" className="rounded-2xl bg-white p-5 text-sm text-slate-600">
          {message || 'Finding nearby places…'}{' '}
          {message && (
            <button className="link" onClick={() => retry((n) => n + 1)}>
              Retry
            </button>
          )}
        </p>
      )}
    </section>
  );
}
