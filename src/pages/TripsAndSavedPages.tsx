import { JourneyPhoto } from '../components/Journey';
import { Report } from '../components/Report';
import React, { useEffect, useState } from 'react';
import { Bookmark, Briefcase, Calendar, Loader2, MapPin, Plus, Trash2 } from 'lucide-react';
import { InteractiveMap } from '../components/InteractiveMap.tsx';
import { LocationActions } from '../components/LocationActions';
import { PlaceVisual, VenuePhoto } from '../components/PlaceVisual.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import type { PlaceItem, SavedItem, TripRecord } from '../types/voyanta.ts';

export const TripsPage: React.FC = () => {
  const { user, navigate, setAuthModalOpen } = useAuth();
  const [places, setPlaces] = useState<PlaceItem[]>([]);
  const [openRoute, setOpenRoute] = useState<number | null>(null);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [error, fail] = useState('');
  const [loading, setLoading] = useState(true);
  const [dayIndex, setDayIndex] = useState(0);
  const [activeTripId, setActiveTripId] = useState<number | null>(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    authFetch('/api/trips')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { trips?: TripRecord[]; places?: PlaceItem[] }) => {
        const list = d.trips ?? [];
        setTrips(list);
        setPlaces(d.places ?? []);
        if (list[0]) setActiveTripId(Number(new URLSearchParams(location.search).get('id')) || list[0].id);
      })
      .catch(() => fail('Could not load your travel library. Please retry.'))
      .finally(() => setLoading(false));
  }, [user]);

  const handleStatusChange = async (tripId: number, status: 'planned' | 'upcoming' | 'completed') => {
    fail('');
    const resp = await authFetch(`/api/trips/${tripId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }).catch(() => null);
    if (!resp?.ok) return fail('Could not save changes. Please retry.');
    if (resp.ok) {
      setTrips((prev) => prev.map((t) => (t.id === tripId ? { ...t, status } : t)));
    }
  };

  const handleDelete = async (tripId: number) => {
    fail('');
    const resp = await authFetch(`/api/trips/${tripId}`, { method: 'DELETE' }).catch(() => null);
    if (!resp?.ok) return fail('Could not save changes. Please retry.');
    if (resp.ok) {
      setTrips((prev) => prev.filter((t) => t.id !== tripId));
      if (activeTripId === tripId) setActiveTripId(null);
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <Briefcase className="mx-auto h-10 w-10 text-blue-700" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-900">Sign in to manage My Trips</h1>
        <p className="mt-1 text-sm text-slate-600">
          Your AI-generated itineraries, routes, and trip history are securely stored in PostgreSQL.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const activeTrip = trips.find((t) => t.id === activeTripId) || trips[0] || null;
  const allDays = activeTrip?.days || [];
  const longTrip = allDays.length > 7;
  const index = dayIndex < allDays.length ? dayIndex : 0;
  const visibleDays = longTrip ? [allDays[index]] : allDays;
  const markers =
    visibleDays
      .flatMap((d) => d.activities)
      .filter((a) => a.placeId != null && Number.isFinite(a.latitude) && Number.isFinite(a.longitude))
      .map((a, idx) => ({
        id: a.placeId ?? `trip-act-${idx}`,
        name: a.placeName,
        category: a.category,
        latitude: a.latitude,
        longitude: a.longitude,
        address: a.address,
      })) ?? [];

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert">
          {error} <button onClick={() => location.reload()}>Retry</button>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">My Trips &amp; Itineraries</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage upcoming plans, status, day-by-day stops, and route maps.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/planner')}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-800"
        >
          <Plus className="h-4 w-4" />
          <span>New AI Trip</span>
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-700" />
          Loading saved trips...
        </div>
      ) : trips.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">You have not saved any trips yet.</p>
          <button
            type="button"
            onClick={() => navigate('/planner')}
            className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Plan Your First Trip
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            {trips.map((trip) => (
              <div
                key={trip.id}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setDayIndex(0);
                    setActiveTripId(trip.id);
                  }
                }}
                onClick={() => {
                  setDayIndex(0);
                  setActiveTripId(trip.id);
                }}
                className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                  activeTrip?.id === trip.id
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-200 bg-white hover:border-blue-300'
                }`}
              >
                <JourneyPhoto destination={trip.destinationName} />
                <p className="text-xs font-bold text-blue-700 mb-2">
                  {trip.currency} {trip.budgetAmount.toLocaleString()} &middot; {trip.adults + trip.children}{' '}
                  {trip.adults + trip.children === 1 ? 'traveller' : 'travellers'}
                </p>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-sm font-bold text-slate-900">{trip.title}</div>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-slate-500">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>
                        {trip.startDate} → {trip.endDate}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm('Delete this saved trip?')) void handleDelete(trip.id);
                    }}
                    aria-label="Delete trip"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-600">
                    {[
                      trip.originCity,
                      trip.destinationName,
                      ...(trip.additionalDestinations || []),
                      ...(trip.roundTrip ? [trip.originCity] : []),
                    ].join(' \u2192 ')}
                  </span>
                  <select
                    aria-label={'Status for ' + trip.title}
                    value={trip.status}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      handleStatusChange(trip.id, e.target.value as 'planned' | 'upcoming' | 'completed')
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                  >
                    <option value="planned">Planned</option>
                    <option value="upcoming">Upcoming</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>
            ))}
          </div>

          {activeTrip && (
            <div className="space-y-5 lg:col-span-8">
              {longTrip && (
                <label className="flex items-center gap-3 text-sm font-semibold">
                  Travel date
                  <select
                    className="rounded-lg border p-2"
                    value={index}
                    onChange={(e) => setDayIndex(Number(e.target.value))}
                  >
                    {allDays.map((d, i) => (
                      <option key={d.dayNumber} value={i}>
                        Day {d.dayNumber} / {d.date}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {markers.length > 0 && (
                <button
                  type="button"
                  className="link inline-flex items-center gap-2"
                  onClick={() => setOpenRoute(openRoute === activeTrip.id ? null : activeTrip.id)}
                >
                  <MapPin size={16} />
                  {openRoute === activeTrip.id ? 'Hide route' : 'View route'}
                </button>
              )}
              {openRoute === activeTrip.id && markers.length > 0 && (
                <InteractiveMap
                  center={[markers[0].latitude, markers[0].longitude]}
                  zoom={12}
                  heightClass="h-[300px]"
                  markers={markers}
                  routePoints={
                    activeTrip.transportPreference === 'none'
                      ? undefined
                      : markers.map((m) => [m.latitude, m.longitude])
                  }
                  onSelectMarker={(id) => {
                    if (typeof id === 'number') navigate(`/place/${id}`);
                  }}
                />
              )}

              <div className="space-y-4">
                <Report key={activeTrip.id} trip={activeTrip} />
                {visibleDays.map((day) => (
                  <div key={day.dayNumber} className="rounded-2xl border border-slate-200 bg-white p-5">
                    <div className="border-b border-slate-100 pb-2">
                      <span className="font-mono text-xs text-blue-700">{day.date}</span>
                      <h2 className="font-display text-base font-bold text-slate-900">
                        Day {day.dayNumber}: {day.theme}
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600">{day.weatherNote}</p>
                    {activeTrip.budgetBreakdown[0]?.dailyEstimates && (
                      <details className="mt-2 text-xs text-slate-700">
                        <summary className="cursor-pointer font-semibold">
                          Estimated group expenses ({activeTrip.currency})
                        </summary>
                        {activeTrip.budgetBreakdown.map((b) => (
                          <div key={b.category} className="mt-1 flex justify-between">
                            <span>{b.category}</span>
                            <strong>{b.dailyEstimates?.[day.dayNumber - 1]?.toLocaleString()}</strong>
                          </div>
                        ))}
                      </details>
                    )}
                    {day.transfers?.map((note) => (
                      <p key={note} className="mt-2 text-sm text-blue-800">
                        {note}
                      </p>
                    ))}
                    <div className="mt-3 space-y-2.5">
                      {day.activities.map((act, i) => (
                        <div key={i} className="rounded-xl bg-slate-50 p-3 text-xs">
                          {places
                            .filter((p) => p.id === act.placeId)
                            .map((p) => (
                              <VenuePhoto key={p.id} place={p} className="h-36 w-full rounded-lg mb-3" />
                            ))}
                          <div className="flex items-center justify-between">
                            <span className="font-semibold uppercase text-blue-700">
                              {act.timeSlot} · {act.placeName}
                            </span>
                            <span className="font-mono text-slate-500">{act.estimatedCost}</span>
                          </div>
                          <p className="mt-1 text-slate-700">{act.notes}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const SavedPage: React.FC = () => {
  const { user, navigate, setAuthModalOpen } = useAuth();
  const [items, setItems] = useState<SavedItem[]>([]);
  const [error, fail] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    authFetch('/api/saved')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { items?: SavedItem[] }) => setItems(d.items ?? []))
      .catch(() => fail('Could not load your travel library. Please retry.'))
      .finally(() => setLoading(false));
  }, [user]);

  const removeSaved = async (id: number) => {
    fail('');
    const resp = await authFetch(`/api/saved/${id}`, { method: 'DELETE' }).catch(() => null);
    if (!resp?.ok) return fail('Could not save changes. Please retry.');
    if (resp.ok) setItems((prev) => prev.filter((i) => i.id !== id));
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <Bookmark className="mx-auto h-10 w-10 text-blue-700" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-900">Sign in to view Saved Places</h1>
        <p className="mt-1 text-sm text-slate-600">
          Bookmark verified hotels, restaurants, attractions, and viewpoints across your trips.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const filtered = items.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'stays') return ['hotel', 'resort', 'homestay'].includes(item.itemType);
    if (filter === 'food') return ['restaurant', 'cafe', 'food'].includes(item.itemType);
    if (filter === 'sights') return ['attraction', 'viewpoint', 'experience'].includes(item.itemType);
    return item.itemType === filter;
  });

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert">
          {error} <button onClick={() => location.reload()}>Retry</button>
        </p>
      )}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="font-display text-2xl font-bold text-slate-900">Saved Places</h1>
        <p className="mt-1 text-sm text-slate-600">
          Your bookmarked hotels, restaurants, food spots, and attractions.
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All Saved' },
            { id: 'destination', label: 'Destinations' },
            { id: 'stays', label: 'Hotels & Stays' },
            { id: 'food', label: 'Restaurants & Food' },
            { id: 'sights', label: 'Attractions & Viewpoints' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                filter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-700" />
          Loading saved collection...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
          <p>No saved items in this category yet.</p>
          <button className="brandButton mt-4" onClick={() => navigate('/explore')}>
            Discover places
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item, position) => {
            const open = () =>
              navigate(
                item.placeId ? '/place/' + item.placeId : '/destinations?q=' + encodeURIComponent(item.title),
              );
            return (
              <div
                key={item.id}
                className="photo-card overflow-hidden rounded-xl border border-slate-200 bg-white"
                onClick={(e) => {
                  if (!(e.target as Element).closest('a,button,dialog')) open();
                }}
              >
                {item.place ? (
                  <VenuePhoto place={item.place} position={position} />
                ) : (
                  <button className="block w-full" aria-label={'View ' + item.title} onClick={open}>
                    <PlaceVisual
                      imageUrl={item.destination?.imageUrl ?? item.imageUrl}
                      title={item.title}
                      category={item.itemType}
                      position={position}
                      className="listing-photo w-full"
                    />
                  </button>
                )}
                <div className="p-4">
                  <div className="text-xs font-medium capitalize text-blue-700">{item.itemType}</div>
                  <h2 className="mt-1 font-display text-base font-bold text-slate-900">{item.title}</h2>
                  {item.subtitle && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.subtitle}</span>
                    </p>
                  )}
                  {item.place ? (
                    <LocationActions point={item.place} />
                  ) : (
                    item.destination && <LocationActions point={item.destination} />
                  )}
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    {item.placeId ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/place/${item.placeId}`)}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Open Place Profile →
                      </button>
                    ) : (
                      <button className="link" onClick={open}>
                        Explore
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeSaved(item.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
