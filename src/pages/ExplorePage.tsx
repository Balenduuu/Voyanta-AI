import { LocationInput } from '../components/LocationInput';
import React, { useEffect, useState } from 'react';
import { CloudSun, List, Map, Compass, Loader2, LocateFixed, Search } from 'lucide-react';
import { InteractiveMap } from '../components/InteractiveMap.tsx';
import { DiscoveryGrid, NearbySections } from '../components/DiscoveryGrid';
import { useAuth } from '../context/AuthContext.tsx';
import type { PlaceItem, WeatherForecast } from '../types/voyanta.ts';

const CATEGORIES = [
  { id: 'all', label: 'All Places' },
  { id: 'hotel', label: 'Hotels' },
  { id: 'resort', label: 'Resorts' },
  { id: 'homestay', label: 'Homestays' },
  { id: 'restaurant', label: 'Restaurants' },
  { id: 'cafe', label: 'Cafes' },
  { id: 'attraction', label: 'Attractions' },
  { id: 'beach', label: 'Beaches' },
  { id: 'waterfall', label: 'Waterfalls' },
  { id: 'temple', label: 'Temples' },
  { id: 'viewpoint', label: 'Viewpoints' },
  { id: 'experience', label: 'Experiences' },
];

export const ExplorePage: React.FC = () => {
  const { currentPath, navigate } = useAuth();
  const params = new URLSearchParams(currentPath.split('?')[1] || '');
  const initialQ = params.get('q') || 'Kerala';
  const initialCat = params.get('category') || 'all';

  const [draft, setDraft] = useState(initialQ);
  const query = initialQ,
    category = initialCat;
  const [focusId, focusPlace] = useState<number | null>(null);
  const [stops, setStops] = useState<number[]>([]);
  const mapView = params.get('view') === 'map';
  const updateSearch = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(values).forEach(([k, v]) => next.set(k, v));
    navigate('/explore?' + next);
  };
  const [sort, setSort] = useState('relevance');
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [places, setPlaces] = useState<PlaceItem[]>([]);
  useEffect(() => {
    focusPlace(null);
    setStops([]);
  }, [query, category, coords, sort]);
  const [center, setCenter] = useState<{
    latitude: number;
    longitude: number;
    city: string;
    country: string;
  } | null>(null);
  const [weatherLocation, setWeatherLocation] = useState('');
  const [weather, setWeather] = useState<WeatherForecast | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [correctedFrom, setCorrectedFrom] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setDraft(query);
    setCoords(null);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const runSearch = async () => {
      setLoading(true);
      setError('');
      setPlaces([]);
      setCenter(null);
      setWeather(null);
      try {
        const sp = new URLSearchParams();
        if (coords) {
          sp.set('lat', String(coords.lat));
          sp.set('lon', String(coords.lon));
        } else if (query.trim()) {
          sp.set('q', query.trim());
        }
        sp.set('category', category);
        sp.set('sort', sort);
        sp.set('limit', '60');

        const resp = await fetch(`/api/places/search?${sp.toString()}`, {
          signal: controller.signal,
        });
        const data = (await resp.json()) as {
          places?: PlaceItem[];
          center?: typeof center;
          correctedFrom?: string | null;
          weatherLocation?: string;
          weather?: WeatherForecast | null;
          error?: string;
          status?: string;
          message?: string;
        };
        if (!resp.ok) throw new Error(data.error || 'Search failed.');
        if (!cancelled) {
          setStatus(data.status || '');
          setNotice(data.message || '');
          setCorrectedFrom(data.correctedFrom || '');
          setPlaces(data.places ?? []);
          setCenter(data.center ?? null);
          setWeatherLocation(data.weatherLocation || '');
          setWeather(data.weather ?? null);
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to fetch places.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    runSearch();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [query, category, sort, coords, retry]);

  const handleNearMe = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in your browser.');
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraft('');
        setCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setSort('distance');
      },
      () => {
        setLoading(false);
        setError('Location permission denied. Please search by city or place name.');
      },
      { timeout: 8000 },
    );
  };

  const mapCenter: [number, number] = center
    ? [center.latitude, center.longitude]
    : places[0]
      ? [places[0].latitude, places[0].longitude]
      : [10, 76.3];

  const routeStops = stops.flatMap((id) => places.filter((p) => p.id === id));
  const routing = routeStops.length >= 2 && focusId === null;
  const stopLimit = Math.min(28, places.length);
  return (
    <div className="space-y-5">
      <div
        className={
          (mapView ? 'explore-map ' : 'explore-list ') + 'rounded-2xl border border-slate-200 bg-white p-5'
        }
      >
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Explore</h1>
            <p className="mt-1 text-xs text-slate-500">
              Find sights, stays and dining nearby. Distances are measured in a straight line.
            </p>
          </div>

          {weather && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
              <CloudSun className="h-4 w-4 text-blue-700" />
              <div>
                <span className="font-semibold text-slate-900">
                  {weatherLocation || center?.city || (coords ? 'Current location' : query)} ·{' '}
                  {weather.currentTempC}°C ({weather.condition})
                </span>
                <span className="ml-2 text-slate-500">Source: Open-Meteo</span>
              </div>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCoords(null);
            updateSearch({ q: draft.trim() || 'Kerala' });
          }}
          className="mt-4 flex flex-col gap-2.5 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <LocationInput
              type="text"
              value={draft}
              onValue={setDraft}
              onSelectLocation={(name) => {
                setCoords(null);
                updateSearch({ q: name });
              }}
              aria-label="Explore location"
              placeholder="City, state, country, hotel, restaurant, cafe, viewpoint..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-4 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            Search
          </button>
          <button
            type="button"
            onClick={handleNearMe}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <LocateFixed className="h-4 w-4 text-blue-700" />
            <span>Near Me</span>
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Explore categories"
            className="discovery-tabs flex flex-wrap items-center gap-1.5"
          >
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.id}
                onClick={() => updateSearch({ category: c.id })}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  category === c.id
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="explore-sort" className="text-slate-500">
              Sort:
            </label>
            <select
              id="explore-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
            >
              <option value="relevance">Relevance</option>
              <option value="distance">Nearest Distance</option>
              <option value="name">Alphabetical (A–Z)</option>
              <option value="rating">Highest Rating</option>
            </select>
          </div>
        </div>
      </div>

      {correctedFrom && center && (
        <div
          role="status"
          className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900"
        >
          Showing results for{' '}
          <strong>
            {center.city}
            {center.country ? `, ${center.country}` : ''}
          </strong>{' '}
          (matched from &ldquo;{correctedFrom}&rdquo;).
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Explore view" className="flex gap-1 w-fit rounded-xl bg-slate-100 p-1">
          {(
            [
              ['list', 'List View', List],
              ['map', 'Map View', Map],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              aria-pressed={mapView === (id === 'map')}
              onClick={() => updateSearch({ view: id })}
              className="flex gap-2 items-center rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 aria-pressed:bg-white aria-pressed:text-blue-700 aria-pressed:shadow-sm"
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {places[0]?.retrievedAt && center && (
          <p className="text-sm text-slate-600" role="status">
            {places.length} results near <strong>{center.city}</strong> · Retrieved{' '}
            {new Date(places[0].retrievedAt).toLocaleTimeString()}
          </p>
        )}
      </div>
      {mapView && !loading && !error && (center || places.length > 0) && (
        <div className="atlas">
          <div className="atlas-index">
            <h2>Places on the map</h2>
            {places.length > 1 && <p>Choose 2{stopLimit > 2 && `–${stopLimit}`} stops in travel order.</p>}
            {routeStops.length >= 2 && !routing && (
              <button className="link" onClick={() => focusPlace(null)}>
                View selected route
              </button>
            )}
            {stops.length > 0 && (
              <button className="link" onClick={() => setStops([])}>
                Clear stops ({stops.length})
              </button>
            )}
            <div className="atlas-list">
              {places.map((p) => (
                <div key={p.id}>
                  <button aria-pressed={p.id === focusId} onClick={() => focusPlace(p.id)}>
                    {p.name}
                    <small>
                      {p.category} &middot; {p.city}
                    </small>
                  </button>
                  <div>
                    {places.length > 1 && (
                      <button
                        aria-pressed={stops.includes(p.id)}
                        disabled={stops.length >= stopLimit && !stops.includes(p.id)}
                        onClick={() => {
                          focusPlace(null);
                          setStops(stops.includes(p.id) ? stops.filter((i) => i !== p.id) : [...stops, p.id]);
                        }}
                      >
                        {stops.includes(p.id)
                          ? 'Stop ' + (stops.indexOf(p.id) + 1) + ' / Remove'
                          : '+ Add stop'}
                      </button>
                    )}
                    <button onClick={() => navigate('/place/' + p.id)}>Details</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <InteractiveMap
            selectedId={focusId}
            routePoints={routing ? routeStops.map((p) => [p.latitude, p.longitude]) : undefined}
            center={mapCenter}
            zoom={query.toLowerCase() === 'kerala' && !coords ? 7 : 13}
            heightClass="h-[460px] lg:h-[620px]"
            markers={[
              ...(!routing && center && center.city !== 'Kerala'
                ? [
                    {
                      id: 'center',
                      name: center.city || query || 'Search center',
                      category: 'destination',
                      latitude: center.latitude,
                      longitude: center.longitude,
                    },
                  ]
                : []),
              ...(routing ? routeStops : places).map((p) => ({
                id: p.id,
                name: p.name,
                category: p.category,
                latitude: p.latitude,
                longitude: p.longitude,
                address: p.address,
              })),
            ]}
            onSelectMarker={(id) => {
              if (typeof id === 'number') navigate(`/place/${id}`);
            }}
          />
        </div>
      )}
      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-700" />
          Finding places nearby…
        </div>
      ) : error ? null : places.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Compass className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-3 font-display text-base font-bold text-slate-900">
            {status === 'unavailable'
              ? 'Live search interrupted'
              : !center
                ? 'Location not found'
                : 'No nearby matches'}
          </h2>
          {status === 'unavailable' && (
            <button className="my-2 text-blue-700 text-sm" onClick={() => setRetry((n) => n + 1)}>
              Retry search
            </button>
          )}
          <p className="mt-1 text-xs text-slate-500">{notice || 'Try another category, district or city.'}</p>
        </div>
      ) : (
        !mapView &&
        (category === 'all' && sort === 'relevance' ? (
          <NearbySections key={currentPath} places={places} />
        ) : (
          <DiscoveryGrid key={currentPath + sort} places={places} />
        ))
      )}
    </div>
  );
};
