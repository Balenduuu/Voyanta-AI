import { Heart } from 'lucide-react';
import { LocationActions, PhotoDialog } from '../components/LocationActions';
import { DishPhoto } from '../components/Journey';
import { useBookmarks } from '../components/useBookmarks';
import { LocationInput } from '../components/LocationInput';
import { photoUrl } from '../lib/photography';
import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2, MapPin, Search, Sparkles, CloudSun } from 'lucide-react';
import { DiscoveryGrid, NearbyPlaces, LoadMore } from '../components/DiscoveryGrid';
import { PlaceVisual } from '../components/PlaceVisual.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import type { DestinationItem, PlaceItem } from '../types/voyanta.ts';

interface FoodDish {
  source: string;
  imageUrl?: string;
  imageCredit?: string;
  imageLicense?: string;
  photoSource?: string;
  url?: string;
  dishName: string;
  description: string;
  dietaryNote: string;
  menuUrl?: string;
  suggestedSpots: string[];
}

const sections = {
  '/destinations': {
    title: 'Destinations',
    subtitle: 'Regional guides, seasonal advice and weather for your next trip.',
    photo: 0,
    filters: [],
  },
  '/accommodation': {
    title: 'Accommodation',
    subtitle: 'Compare places to stay and check rates directly with each property.',
    photo: 7,
    filters: [
      ['stays', 'All stays'],
      ['hotel', 'Hotels'],
      ['resort', 'Resorts'],
      ['homestay', 'Homestays & guest houses'],
    ],
  },
  '/food-dining': {
    title: 'Food & Dining',
    subtitle: 'Find local restaurants or discover traditional dishes and their ingredients.',
    photo: 3,
    filters: [
      ['food', 'Restaurants'],
      ['cafe', 'Cafes'],
      ['cuisine', 'Traditional Local Cuisine'],
    ],
  },
  '/things-to-do': {
    title: 'Things to Do',
    subtitle: 'Discover landmarks, outdoor adventures and cultural highlights.',
    photo: 6,
    filters: [
      ['experiences', 'All'],
      ['sightseeing', 'Sightseeing'],
      ['adventure', 'Adventure'],
      ['nature', 'Nature'],
      ['beach', 'Beaches'],
      ['waterfall', 'Waterfalls'],
      ['temple', 'Temples'],
      ['cultural', 'Cultural'],
      ['activities', 'Activities'],
    ],
  },
} as const;

function DestinationConditions({ city }: { city: DestinationItem }) {
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  async function check() {
    setPending(true);
    try {
      const response = await fetch(
        '/api/weather?' +
          new URLSearchParams({
            lat: String(city.latitude),
            lon: String(city.longitude),
          }),
      );
      if (!response.ok) throw Error();
      const { weather } = await response.json();
      setStatus(weather.currentTempC + '\u00b0C \u00b7 ' + weather.condition + ' \u00b7 Open-Meteo');
    } catch {
      setStatus('Weather unavailable. Try again later.');
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="mt-3 space-y-2 text-xs text-slate-600">
      <p>
        <strong>Best time to visit</strong>{' '}
        {city.stateRegion === 'Kerala' ? (
          <a
            className="text-blue-700 underline"
            href="https://www.keralatourism.org/faq/20-things-to-know-before-you-visit-kerala"
            target="_blank"
            rel="noopener noreferrer"
          >
            November to February (Kerala Tourism)
          </a>
        ) : (
          city.seasonTag || 'Check seasonal conditions'
        )}
      </p>
      <button
        disabled={pending}
        className="inline-flex items-center gap-1 font-semibold text-blue-700"
        onClick={check}
        aria-label={'Weather for ' + city.name}
      >
        <CloudSun size={16} />
        {pending ? 'Checking weather...' : status ? 'Refresh weather' : 'Check weather'}
      </button>
      <p role="status">{status}</p>
    </div>
  );
}

export function CategoryDirectoryPage({ mode }: { mode: keyof typeof sections }) {
  const { navigate, currentPath } = useAuth();
  const params = new URLSearchParams(currentPath.split('?')[1]);
  const meta = sections[mode];
  const cityQuery = params.get('q')?.trim() || 'Kerala';
  const [draft, setDraft] = useState(mode === '/destinations' && !params.has('q') ? '' : cityQuery);
  const [notice, setNotice] = useState('');
  const category = meta.filters.find(([id]) => id === params.get('category'))?.[0] ?? meta.filters[0]?.[0];
  const cuisine = category === 'cuisine';
  const region = cityQuery.toLowerCase() === 'kerala';
  function update(key: string, value: string) {
    params.set(key, value);
    navigate(mode + '?' + params);
  }
  const pageSize = mode === '/destinations' ? 9 : 6;
  const [destinations, setDestinations] = useState<DestinationItem[]>([]);
  const [places, setPlaces] = useState<PlaceItem[]>([]);
  const headerPhoto = photoUrl(destinations[0]?.imageUrl);
  const [resolved, setResolved] = useState('');
  const [zoomGuide, setZoomGuide] = useState<number | null>(null);
  const [dishDetail, openDish] = useState<FoodDish | null>(null);
  const [dishes, setDishes] = useState<FoodDish[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(''),
    [sort, sortBy] = useState('default'),
    [page, move] = useState(0),
    [error, fail] = useState('');
  const selectRows = <
    T extends {
      name: string;
      country: string | null;
      rating?: number | null;
      distanceKm?: number | null;
    },
  >(
    rows: T[],
  ) =>
    rows
      .filter((p) => (p.name + ' ' + p.country).toLowerCase().includes(filter.toLowerCase()))
      .sort((a, b) =>
        sort === 'distance'
          ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
          : sort === 'name'
            ? a.name.localeCompare(b.name)
            : sort === 'rating'
              ? (b.rating || 0) - (a.rating || 0)
              : 0,
      );
  const [saveError, setSaveError] = useState('');
  const { saved, save, busy } = useBookmarks(setSaveError, mode === '/destinations');
  const cities = selectRows(destinations),
    results = selectRows(places),
    total = mode === '/destinations' ? cities.length : results.length;
  useEffect(() => {
    setFilter('');
    setDraft(mode === '/destinations' && !params.has('q') ? '' : cityQuery);
  }, [cityQuery, mode]);
  useEffect(() => {
    move(0);
  }, [filter, sort, cityQuery]);
  const [retry, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const url =
      mode === '/destinations'
        ? '/api/destinations?q=' + encodeURIComponent(params.has('q') ? cityQuery : '')
        : cuisine
          ? '/api/food/guide?destination=' + encodeURIComponent(cityQuery)
          : '/api/places/search?' +
            new URLSearchParams({
              q: cityQuery,
              category: category === 'food' ? 'restaurant' : category || 'all',
              limit: '60',
            });
    setLoading(true);
    setPlaces([]);
    setResolved('');
    setNotice('');
    setDestinations([]);
    setDishes([]);
    fail('');
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.status === 'unavailable') {
          fail(data.message);
          return;
        }
        setNotice(data.message || '');
        setResolved(data.center?.city || data.destination || data.destinations?.[0]?.name || '');
        setDestinations(data.destinations ?? []);
        const unique = new Map<string, FoodDish>();
        for (const dish of (data.dishes ?? []) as FoodDish[]) {
          const key = dish.dishName.trim().toLowerCase();
          if (key && !unique.has(key)) unique.set(key, dish);
        }
        setDishes([...unique.values()]);
        setPlaces(data.places ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail(cuisine ? 'No regional dish guide is available right now.' : 'Could not load listings.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [mode, cityQuery, category, cuisine, retry, currentPath]);

  return (
    <div className="directory space-y-6">
      {saveError && <p role="alert">{saveError}</p>}
      <div
        className="directory-heading"
        style={
          headerPhoto
            ? {
                backgroundImage:
                  "linear-gradient(95deg,#062334 2%,#092b38dd 40%,#092b3822 100%),url('" + headerPhoto + "')",
                backgroundSize: 'cover',
                backgroundPosition: 'center 50%',
              }
            : undefined
        }
      >
        <div className="eyebrow">
          <MapPin size={14} />{' '}
          {mode === '/destinations' && region ? 'Regional guides' : resolved || cityQuery}
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900">{meta.title}</h1>
        <p className="mt-1 text-sm text-slate-600">{meta.subtitle}</p>

        <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center flex-wrap">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update('q', draft.trim() || 'Kerala');
            }}
            className="flex flex-auto gap-2 max-w-lg min-w-0"
          >
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
              <LocationInput
                type="text"
                value={draft}
                onValue={setDraft}
                onSelectLocation={(value) => update('q', value)}
                aria-label="Search worldwide locations"
                placeholder="City, village, district, state or country"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Search
            </button>
          </form>
        </div>
      </div>
      {meta.filters.length > 0 && (
        <div
          role="group"
          aria-label={meta.title + ' categories'}
          className="discovery-tabs flex flex-wrap gap-2"
        >
          {meta.filters.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={category === id}
              onClick={() => update('category', id)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-blue-400 aria-pressed:bg-blue-700 aria-pressed:text-white aria-pressed:border-blue-700"
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {cuisine && notice && (
        <p className="panel" role="status">
          {notice}{' '}
          <button
            type="button"
            className="link ml-2"
            disabled={loading}
            onClick={() => refresh((n) => n + 1)}
          >
            Retry regional dishes
          </button>
        </p>
      )}
      {cuisine && dishes.length > 0 && !loading && !error && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap gap-2 items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900">Regional dishes</h2>
            <span className="text-xs text-slate-500">
              {region ? 'Regional dishes. Check menus directly.' : 'Confirm current menus with each venue.'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {dishDetail && (
              <PhotoDialog title={dishDetail.dishName} close={() => openDish(null)}>
                <DishPhoto
                  imageUrl={dishDetail.imageUrl}
                  name={dishDetail.dishName}
                  source={dishDetail.source}
                  large
                />
                <p className="mt-3 text-sm">{dishDetail.description}</p>
                <p className="my-2 text-sm text-slate-600">
                  {dishDetail.dietaryNote} · {dishDetail.source}
                </p>
                {dishDetail.url && (
                  <a className="link" target="_blank" rel="noreferrer" href={dishDetail.url}>
                    Dish source ↗
                  </a>
                )}
                {dishDetail.suggestedSpots.map((spot) => (
                  <div className="mt-3" key={spot}>
                    <strong>{spot}</strong>
                    <div className="location-actions">
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={
                          'https://www.google.com/maps/search/?api=1&query=' +
                          encodeURIComponent(
                            spot +
                              (dishDetail.source === 'Kerala Tourism' ? ', Kerala, India' : ', ' + cityQuery),
                          )
                        }
                      >
                        <MapPin size={15} />
                        View on Map
                      </a>
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={
                          'https://www.google.com/maps/dir/?api=1&destination=' +
                          encodeURIComponent(
                            spot +
                              (dishDetail.source === 'Kerala Tourism' ? ', Kerala, India' : ', ' + cityQuery),
                          )
                        }
                      >
                        Get Directions
                      </a>
                    </div>
                  </div>
                ))}
                {dishDetail.menuUrl && (
                  <a className="link" target="_blank" rel="noreferrer" href={dishDetail.menuUrl}>
                    View menu ↗
                  </a>
                )}
              </PhotoDialog>
            )}
            {dishes.slice(0, (page + 1) * pageSize).map((dish, i) => (
              <div
                key={i}
                onClick={(e) => {
                  if (!(e.target as Element).closest('a')) openDish(dish);
                }}
                className="recipe photo-card rounded-xl overflow-hidden border border-slate-200 bg-white p-4"
              >
                <button
                  className="dish-photo block"
                  aria-label={'View ' + dish.dishName}
                  onClick={() => openDish(dish)}
                >
                  <DishPhoto
                    imageUrl={dish.imageUrl}
                    name={dish.dishName}
                    source={dish.source}
                    position={i}
                  />
                </button>
                {dish.imageCredit && (
                  <a
                    className="text-xs text-slate-500"
                    href={dish.photoSource}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {dish.imageCredit} {dish.imageLicense}
                  </a>
                )}
                <p className="mb-2 text-xs font-bold text-blue-700">
                  {dish.url ? (
                    <a className="underline" target="_blank" rel="noopener noreferrer" href={dish.url}>
                      {dish.source}
                    </a>
                  ) : (
                    dish.source
                  )}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-900">{dish.dishName}</h3>
                  <span className="text-xs font-medium text-blue-700">{dish.dietaryNote}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{dish.description}</p>
                {dish.menuUrl && dish.suggestedSpots.length > 0 && (
                  <div className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-700">
                    <p className="font-semibold mb-1">Where to try it</p>
                    {dish.suggestedSpots.map((venue) => (
                      <div key={venue}>
                        <p>{venue}</p>
                        <div className="mt-2 flex gap-4 font-medium text-blue-700">
                          <a
                            className="inline-flex items-center gap-1"
                            target="_blank"
                            rel="noopener noreferrer"
                            href={
                              'https://www.google.com/maps/search/?api=1&query=' +
                              encodeURIComponent(
                                venue +
                                  (dish.source === 'Kerala Tourism' ? ', Kerala, India' : ', ' + cityQuery),
                              )
                            }
                          >
                            <MapPin size={14} />
                            Find on map
                          </a>
                          <a
                            className="underline"
                            target="_blank"
                            rel="noopener noreferrer"
                            href={dish.menuUrl}
                          >
                            {dish.menuUrl?.endsWith('.pdf') ? 'Published menu (PDF)' : 'View menu'}
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {!cuisine && (
        <div className="directory-tool flex flex-wrap gap-3 items-center text-sm">
          <strong className="mr-auto">
            {loading ? 'Searching...' : total + ' ' + (total === 1 ? 'result' : 'results')}
          </strong>
          <input
            className="border rounded-xl p-2"
            value={filter}
            aria-label="Filter listings"
            placeholder="Filter name or country"
            onChange={(e) => setFilter(e.target.value)}
          />
          <select aria-label="Order results" value={sort} onChange={(e) => sortBy(e.target.value)}>
            <option value="default">Recommended</option>
            <option value="name">Alphabetical</option>
            {mode !== '/destinations' && <option value="distance">Nearest first</option>}
            {mode !== '/destinations' && <option value="rating">Rating</option>}
          </select>
        </div>
      )}
      {error && (
        <div role="alert">
          {error}{' '}
          <button className="link" onClick={() => refresh((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}
      {!cuisine && !loading && !total && !error && (places.length > 0 || mode === '/destinations') && (
        <p role="status">{notice || 'No matching listings. Try another search.'}</p>
      )}
      {loading ? (
        <div
          role="status"
          className="loading-surface flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500"
        >
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-700" />
          Loading listings...
        </div>
      ) : cuisine ? null : mode === '/destinations' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {cities.slice(0, (page + 1) * pageSize).map((d, position) => (
            <article
              key={d.id}
              onClick={(e) => {
                if (cities.length > 1 && !(e.target as Element).closest('a,button,dialog'))
                  navigate('/destinations?q=' + encodeURIComponent(d.name));
              }}
              className={
                'guide relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-all hover:border-blue-300 ' +
                (cities.length === 1 ? 'guide-wide' : '')
              }
            >
              <button
                className="keep"
                disabled={busy}
                aria-pressed={saved.some((i) => i.destinationId === d.id)}
                aria-label={(saved.some((i) => i.destinationId === d.id) ? 'Unsave ' : 'Save ') + d.name}
                onClick={() =>
                  save(
                    d,
                    saved.find((i) => i.destinationId === d.id),
                  )
                }
              >
                <Heart size={17} />
              </button>
              <button
                type="button"
                className="guide-photo block w-full"
                aria-label={'View ' + d.name}
                onClick={() =>
                  cities.length === 1
                    ? setZoomGuide(d.id)
                    : navigate('/destinations?q=' + encodeURIComponent(d.name))
                }
              >
                <PlaceVisual
                  large={cities.length === 1}
                  position={position}
                  imageUrl={d.imageUrl}
                  title={d.name}
                  category="destination"
                  credit={d.imageCredit}
                  className="h-48 w-full"
                  showCredit
                />
              </button>
              {zoomGuide === d.id && (
                <PhotoDialog title={d.name} close={() => setZoomGuide(null)}>
                  <PlaceVisual
                    large
                    title={d.name}
                    imageUrl={d.imageUrl}
                    category="destination"
                    showCredit
                    credit={d.imageCredit}
                    className="w-full h-[45dvh] rounded-xl"
                  />
                  <p className="my-3 text-sm">{d.summary}</p>
                  <LocationActions point={d} />
                </PhotoDialog>
              )}
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="text-xs text-slate-500">
                    {d.stateRegion ? `${d.stateRegion}, ` : ''}
                    {d.country}
                  </div>
                  <h2 className="mt-1 font-display text-lg font-bold text-slate-900">{d.name}</h2>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-600">
                    {d.summary || `Discover verified places in ${d.name}, ${d.country}.`}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    {d.latitude.toFixed(4)}, {d.longitude.toFixed(4)} &middot; {d.providerSource}
                  </p>
                  {d.imageSourceUrl && (
                    <a className="link text-xs" href={d.imageSourceUrl} target="_blank" rel="noreferrer">
                      Photo source
                    </a>
                  )}
                  <DestinationConditions city={d} />
                  <LocationActions point={d} />
                  <div className="guide-links">
                    {(cities.length === 1
                      ? [
                          ['Attractions', '/things-to-do?'],
                          ['Stays', '/accommodation?'],
                          ['Local food', '/food-dining?category=cuisine&'],
                          ['Explore map', '/explore?view=map&'],
                        ]
                      : [['Open guide', '/destinations?']]
                    ).map(([label, path]) => (
                      <button
                        key={path}
                        onClick={() =>
                          navigate(path + 'q=' + encodeURIComponent(region ? d.name : cityQuery))
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => navigate(`/explore?q=${encodeURIComponent(!region ? cityQuery : d.name)}`)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    <span>Explore Places</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/planner?dest=${encodeURIComponent(!region ? cityQuery : d.name)}`)
                    }
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Plan Trip</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : error && !places.length ? null : places.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            {notice || 'No places found for this location and category.'}
          </p>
          <button
            type="button"
            onClick={() => navigate(`/explore?q=${encodeURIComponent(cityQuery)}`)}
            className="mt-3 inline-flex items-center gap-1 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
          >
            <span>Search all categories</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <DiscoveryGrid key={filter + ':' + sort} places={results} />
      )}
      {!loading && !error && (cuisine || mode === '/destinations') && (
        <LoadMore
          shown={(page + 1) * pageSize}
          total={cuisine ? dishes.length : total}
          more={() => move((n) => n + 1)}
        />
      )}
      {mode === '/destinations' && params.has('q') && cities.length === 1 && destinations.length === 1 && (
        <NearbyPlaces key={cities[0].id} city={cities[0]} />
      )}
    </div>
  );
}
