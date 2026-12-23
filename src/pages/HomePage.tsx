import { useBookmarks } from '../components/useBookmarks';
import { LocationInput } from '../components/LocationInput';
import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Heart,
  Search,
  Sparkles,
  CalendarDays,
  CloudSun,
  Hotel,
  Utensils,
  Landmark,
  Compass,
  TreePalm,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { photoUrl } from '../lib/photography';
import { PlaceVisual } from '../components/PlaceVisual';
import { NearbySections } from '../components/DiscoveryGrid';
import { authFetch } from '../lib/firebase';
import type { DestinationItem, TripRecord, PlaceItem } from '../types/voyanta';

function Calendar({ trips }: { trips: TripRecord[] }) {
  const [month, move] = useState(new Date());
  const y = month.getFullYear(),
    m = month.getMonth();
  const { navigate } = useAuth();
  return (
    <section className="panel">
      <div className="sectionTitle">
        <h3>{month.toLocaleString('en', { month: 'long', year: 'numeric' })}</h3>
        {[-1, 1].map((i) => (
          <button
            key={i}
            aria-label={i === 1 ? 'Next month' : 'Previous month'}
            onClick={() => move(new Date(y, m + i, 1))}
          >
            {i === 1 ? <ChevronRight /> : <ChevronLeft />}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm">
        {'SMTWTFS'.split('').map((x, i) => (
          <b key={i}>{x}</b>
        ))}
        {Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
          const day = new Date(y, m, i + 1, 12),
            iso = [y, String(m + 1).padStart(2, '0'), String(i + 1).padStart(2, '0')].join('-');
          const trip = trips.find((t) => t.startDate <= iso && t.endDate >= iso);
          return (
            <button
              key={iso}
              title={trip?.title || 'Plan from ' + iso}
              style={{ gridColumnStart: !i ? day.getDay() + 1 : undefined }}
              className={
                'rounded-lg py-1 hover:bg-blue-50 hover:text-blue-700 ' +
                (trip
                  ? 'bg-blue-700 text-white'
                  : day.toDateString() === new Date().toDateString()
                    ? 'ring-1 ring-blue-600'
                    : '')
              }
              onClick={() => navigate(trip ? '/trips?id=' + trip.id : '/planner?start=' + iso)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </section>
  );
}
export function HomePage() {
  const { user, navigate } = useAuth();
  const [cities, setCities] = useState<DestinationItem[]>([]),
    [spots, setSpots] = useState<PlaceItem[]>([]),
    [trips, setTrips] = useState<TripRecord[]>([]),
    [recent, setRecent] = useState<PlaceItem[]>([]);
  const [query, setQuery] = useState(''),
    [slide, setSlide] = useState(0),
    [offset, rotate] = useState(0),
    [error, fail] = useState(''),
    { saved, busy, save } = useBookmarks(fail);
  const town = cities[slide] || cities[0];
  const [finding, setFinding] = useState(true);
  const [conditions, setConditions] = useState<string>('');
  useEffect(() => {
    setConditions('');
    if (!town) return;
    const controller = new AbortController();
    fetch('/api/weather?lat=' + town.latitude + '&lon=' + town.longitude, {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(({ weather: w }) => {
        if (!Number.isFinite(w.currentTempC)) throw Error();
        setConditions(w.currentTempC + '\u00b0C / ' + w.condition);
      })
      .catch(() => {
        if (!controller.signal.aborted) setConditions('Forecast unavailable');
      });
    return () => controller.abort();
  }, [town]);
  useEffect(() => {
    let active = true;
    async function get(url: string, key: string, update: Function) {
      try {
        const r = await authFetch('/api/' + url);
        if (!r.ok) throw Error();
        const data = await r.json();
        if (active) {
          update(data[key]);
          if (!data[key]?.length && url === 'destinations')
            fail('Search for a destination to start exploring.');
        }
      } catch {
        if (active) fail('Some travel information could not load.');
      }
    }
    get('destinations', 'destinations', setCities);
    setFinding(true);
    void get('featured', 'places', setSpots).finally(() => {
      if (active) setFinding(false);
    });
    if (user) {
      get('trips', 'trips', setTrips);

      get('recent', 'places', setRecent);
    } else {
      setTrips([]);
      setRecent([]);
    }
    return () => {
      active = false;
    };
  }, [user?.id]);
  const order = cities.map((d) => d.name);
  const score = (d: DestinationItem) =>
    (d.isFeatured ? 100 : 0) +
    (order.includes(d.name) && d.isFeatured ? 200 : 0) +
    (user?.preferences?.interests?.filter((i) =>
      d.summary?.toLowerCase().includes(i.toLowerCase().replaceAll('_', ' ')),
    ).length || 0) *
      10 -
    (order.includes(d.name) ? order.indexOf(d.name) : 20);
  const featured = cities.filter((d) => d.id).sort((a, b) => score(b) - score(a));
  const show = [...featured.slice(offset), ...featured.slice(0, offset)].slice(0, 4);
  const hero = town?.name || '';
  const upcoming = trips
    .filter((t) => t.endDate >= new Date().toISOString().slice(0, 10) && t.status !== 'completed')
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return (
    <div className="discovery">
      {user && <h2 className="mb-4 text-xl font-bold">Welcome back, {user.displayName.split(' ')[0]}</h2>}
      <section
        className="cover"
        style={{
          backgroundColor: '#062334',
          backgroundImage: photoUrl(town?.imageUrl)
            ? 'linear-gradient(90deg,rgba(3,22,33,.88),rgba(5,27,35,.44)),url("' +
              photoUrl(town?.imageUrl) +
              '")'
            : 'linear-gradient(110deg,#051c2e,#085664)',
        }}
      >
        <div className="eyebrow">Destination spotlight &nbsp; / &nbsp; {town?.country || 'Worldwide'}</div>
        <h1>
          Discover <em>{hero || 'the world'}</em>
        </h1>
        <p className="line-clamp-2">
          {town?.summary || 'Find places to stay, local flavours and memorable sights near your destination.'}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate('/explore?q=' + encodeURIComponent(query.trim() || hero));
          }}
        >
          <Search className="text-slate-500 ml-2 shrink-0" size={20} />
          <LocationInput
            type="text"
            value={query}
            onValue={setQuery}
            onSelectLocation={(name) => navigate('/explore?q=' + encodeURIComponent(name))}
            aria-label="Destination"
            placeholder="Where do you want to go?"
            className="flex-1 min-w-0 text-sm text-slate-900 outline-none"
          />
          <button className="brandButton" aria-label="Search">
            <span className="hidden sm:inline">Explore</span>
            <ArrowRight size={17} />
          </button>
        </form>
        <div className="cover-actions">
          <button onClick={() => navigate('/planner')}>
            <Sparkles size={18} /> Plan with AI <ArrowRight size={16} />
          </button>
          <span hidden={!town} title="Open-Meteo">
            <CloudSun size={18} /> {hero} &middot; {conditions || 'Checking weather...'}
          </span>
        </div>
        {town && (
          <div className="slides">
            <button onClick={() => navigate('/destinations?q=' + encodeURIComponent(hero))}>
              <MapPin size={16} />
              {hero}
            </button>
            {order.length > 1 && (
              <>
                <button
                  aria-label="Previous photo"
                  onClick={() => setSlide((slide + order.length - 1) % order.length)}
                >
                  <ChevronLeft size={18} />
                </button>
                <span>
                  {String(slide + 1).padStart(2, '0')} &nbsp; / &nbsp; {String(order.length).padStart(2, '0')}
                </span>
                <button aria-label="Next photo" onClick={() => setSlide((slide + 1) % order.length)}>
                  <ChevronRight size={18} />
                </button>
              </>
            )}
          </div>
        )}
        {town?.imageCredit && (
          <a
            className="text-xs text-white/90"
            href={town.imageSourceUrl || undefined}
            target="_blank"
            rel="noreferrer"
          >
            {town.imageCredit}
          </a>
        )}
      </section>
      <nav className="quick-travel" aria-label="Explore travel categories">
        {[
          { name: 'Explore map', path: '/explore?view=map', Icon: Compass },
          { name: 'Accommodation', path: '/accommodation', Icon: Hotel },
          { name: 'Food & Dining', path: '/food-dining', Icon: Utensils },
          { name: 'Destinations', path: '/destinations', Icon: TreePalm },
          { name: 'Things to Do', path: '/things-to-do', Icon: Landmark },
        ].map(({ name, path, Icon }) => (
          <button key={path} onClick={() => navigate(path)}>
            <Icon size={18} />
            {name}
          </button>
        ))}
      </nav>
      {!cities.length && !error && (
        <div className="loading-surface panel mt-4" role="status">
          Loading destinations...
        </div>
      )}
      {error && (
        <p role="alert">
          {error} <button onClick={() => location.reload()}>Retry</button>
        </p>
      )}
      <div className="sectionTitle">
        <h2>{user ? 'Recommended for you' : 'Explore destinations'}</h2>
        <button className="link" onClick={() => navigate('/destinations')}>
          View all <ArrowRight size={16} />
        </button>
        {[-1, 1].map((i) => (
          <button
            key={i}
            className="round"
            aria-label={i === 1 ? 'Next destinations' : 'Previous destinations'}
            onClick={() => rotate((offset + i + featured.length) % (featured.length || 1))}
          >
            {i === 1 ? <ChevronRight /> : <ChevronLeft />}
          </button>
        ))}
      </div>
      <div className="cityGrid">
        {!cities.length &&
          !error &&
          [1, 2, 3, 4].map((n) => <div className="animate-pulse bg-slate-100 rounded-2xl h-56" key={n} />)}
        {show.map((d, position) => {
          const item = saved.find((i) => i.destinationId === d.id);
          return (
            <article className="city" key={d.id}>
              <button onClick={() => navigate('/destinations?q=' + encodeURIComponent(d.name))}>
                <PlaceVisual
                  imageUrl={d.imageUrl}
                  title={d.name}
                  position={position}
                  category="destination"
                  className="city-photo"
                />
                <div>
                  <strong>{d.name}</strong>
                  <span>
                    <MapPin size={14} />
                    {d.country}
                  </span>
                </div>
              </button>
              <button
                aria-label={(item ? 'Unsave ' : 'Save ') + d.name}
                disabled={busy}
                onClick={() => save(d, item)}
              >
                <Heart size={17} fill={item ? '#e84066' : 'none'} color={item ? '#e84066' : 'currentColor'} />
              </button>
            </article>
          );
        })}
      </div>
      {user && (
        <>
          <div className="sectionTitle">
            <h2>Your travel calendar</h2>
            <button className="link" onClick={() => navigate('/trips')}>
              My trips <ArrowRight size={16} />
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <Calendar trips={trips} />
            <section className="panel space-y-3">
              <h3>Upcoming trips & budgets</h3>
              {upcoming.length === 0 && (
                <button className="link" onClick={() => navigate('/planner')}>
                  Plan your first trip
                </button>
              )}
              {upcoming.map((t) => (
                <button
                  key={t.id}
                  className="flex items-center gap-2 text-sm"
                  onClick={() => navigate('/trips?id=' + t.id)}
                >
                  <CalendarDays size={16} />
                  {t.destinationName} · {t.startDate} · {t.currency === 'INR' ? '\u20b9' : t.currency}{' '}
                  {t.budgetAmount.toLocaleString(t.currency === 'INR' ? 'en-IN' : undefined)}
                </button>
              ))}
              <h3>Saved places ({saved.length})</h3>
              <button className="link" onClick={() => navigate('/saved')}>
                {saved
                  .slice(0, 4)
                  .map((s) => s.title)
                  .join(', ') || 'Browse your collection'}
              </button>
              <h3>Recently viewed</h3>
              {recent.map((p) => (
                <button className="link mr-3" key={p.id} onClick={() => navigate('/place/' + p.id)}>
                  {p.name}
                </button>
              ))}
              {!recent.length && <span>Open a place to see it here.</span>}
              <button className="brandButton" onClick={() => navigate('/chatbot')}>
                Ask AI for recommendations
              </button>
            </section>
          </div>
        </>
      )}
      <section className="space-y-5">
        <div className="sectionTitle">
          <h2>Explore Kerala</h2>
          <button className="link" onClick={() => navigate('/explore?q=Kerala')}>
            View all <ArrowRight size={16} />
          </button>
        </div>
        {finding ? (
          <div role="status" className="loading-surface rounded-2xl p-6 text-sm text-slate-600">
            Finding sights, stays and dining…
          </div>
        ) : spots.length ? (
          <NearbySections places={spots} />
        ) : (
          <p role="status" className="text-sm text-slate-600">
            No verified listings available. Search a location to explore nearby.
          </p>
        )}
      </section>
      <section className="concierge">
        <Sparkles />
        <div>
          <h2>Make the journey yours</h2>
          <p>
            Set your pace, compare daily costs and plan each stop with an AI itinerary tailored to your
            interests.
          </p>
        </div>
        <button className="brandButton" onClick={() => navigate('/planner')}>
          AI Trip Planner <ArrowRight size={16} />
        </button>
      </section>
      <a className="link mt-6" href="/help">
        Photo credits · Unsplash & Wikimedia Commons
      </a>
    </div>
  );
}
