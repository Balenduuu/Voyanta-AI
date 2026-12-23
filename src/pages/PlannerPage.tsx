import {
  TripHighlights,
  DayServices,
  ExpenseChart,
  type TripDestination,
} from '../components/TripHighlights';
import { PlaceVisual, VenuePhoto } from '../components/PlaceVisual';
import { LocationInput } from '../components/LocationInput';
import React, { useMemo, useState } from 'react';
import { BookmarkCheck, Calendar, Loader2, MapPin, Sparkles, Users } from 'lucide-react';
import { InteractiveMap } from '../components/InteractiveMap.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import type { ItineraryDay, PlaceItem } from '../types/voyanta.ts';

interface GeneratedPlan {
  title: string;
  summary: string;
  projectedTotal: number;
  budgetWarning: string;
  days: ItineraryDay[];
  budgetBreakdown: Array<{
    category: string;
    estimatedRange: string;
    projectedCost: number;
    dailyEstimates: number[];
    notes: string;
    percent: number;
    daily: string[];
  }>;
  practicalTips: string[];
  alternatives: string[];
}

const RATE_FIELDS = {
  room: 'Room per night',
  food: 'Meals per person per day',
  local: 'Local travel per person per day',
  fare: 'Fare per person per transfer',
  activities: 'Visits per person per day',
};
type Result = {
  destinations?: TripDestination[];
  itinerary?: GeneratedPlan;
  groundedPlaces?: PlaceItem[];
  error?: string;
  completed?: number;
};
async function checkResponse(response: Response) {
  if (response.ok) return;
  const fallback = 'Could not complete your request. Please try again.';
  if (response.status === 429) throw new Error('Too many requests. Wait a moment and try again.');
  if (response.status === 413)
    throw new Error('This itinerary is too large to save. Try splitting it into shorter trips.');
  if (response.status === 401) throw new Error('Please sign in again to save your trip.');
  if (response.status >= 500)
    throw new Error('The planner is temporarily unavailable. Please try again shortly.');
  const message = (await response.json().catch(() => ({}))).error;
  throw new Error(
    typeof message === 'string' && message.length < 240 && !/traceback|value error|^body[. ]/i.test(message)
      ? message
      : fallback,
  );
}
async function readPlan(response: Response, progress: (n: number) => void): Promise<Result> {
  await checkResponse(response);
  if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson'))
    return response.json();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += value;
    const lines = pending.split('\n');
    pending = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as Result;
      if (event.itinerary) return event;
      if (event.completed !== undefined) progress(event.completed);
    }
  }
  throw new Error('Your connection ended before all days were planned. Please try again.');
}

function messageFor(error: unknown) {
  return error instanceof Error &&
    !(error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException)
    ? error.message
    : 'Could not reach the planner. Check your connection and retry.';
}

const INTEREST_OPTIONS = [
  'Famous tourist attractions',
  'Nature',
  'Adventure',
  'Historical places',
  'Religious places',
  'Beaches',
  'Shopping',
  'Hidden gems',
  'Cultural experiences',
  'Architecture',
  'Family Friendly',
  'Wellness & Spa',
];

export const PlannerPage: React.FC = () => {
  const { user, currentPath, navigate, setAuthModalOpen } = useAuth();
  const params = new URLSearchParams(currentPath.split('?')[1] || '');
  const initialDest = params.get('dest') || 'Munnar';
  const initialStart = params.get('start') || new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const [originCity, setOriginCity] = useState(user?.homeCity || 'Thrissur');
  const [destinationName, setDestinationName] = useState(initialDest);
  const [stops, setStops] = useState('');
  const [roundTrip, setRoundTrip] = useState(false);
  const additionalDestinations = stops
    .split(';')
    .map((city) => city.trim())
    .filter(Boolean);
  const route = [
    originCity,
    destinationName,
    ...additionalDestinations,
    ...(roundTrip ? [originCity] : []),
  ].join(' \u2192 ');
  const [startDate, setStartDate] = useState(initialStart);
  const [endDate, setEndDate] = useState(() => {
    const d = new Date(initialStart);
    if (!Number.isFinite(+d)) return '';
    d.setUTCDate(d.getUTCDate() + 2);
    return d.toISOString().slice(0, 10);
  });
  const [adults, setAdults] = useState(user?.preferences?.travelType === 'solo' ? 1 : 2);
  const [children, setChildren] = useState(0);
  const [budgetAmount, setBudgetAmount] = useState(
    user?.preferences?.currency && user.preferences.currency !== 'INR' ? 1800 : 18000,
  );
  const [currency, setCurrency] = useState(user?.preferences?.currency || 'INR');
  const [travelType, setTravelType] = useState(user?.preferences?.travelType || 'cultural');
  const [transportPreference, setTransportPreference] = useState(
    user?.preferences?.transportPreference || 'public_transit',
  );
  const [accommodationPreference, setAccommodationPreference] = useState(
    user?.preferences?.accommodationPreference || 'hotel',
  );
  const [foodPreference, setFoodPreference] = useState(user?.preferences?.foodPreference || 'local');
  const [interests, setInterests] = useState<string[]>([]);
  const [specialRequirements, setSpecialRequirements] = useState(
    user?.preferences?.accessibilityNeeds === 'none' ? '' : user?.preferences?.accessibilityNeeds || '',
  );

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<GeneratedPlan | null>(null);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [destinations, setDestinations] = useState<TripDestination[]>([]);
  const excluded = [
    transportPreference === 'none' && 'Transportation',
    accommodationPreference === 'none' && 'Accommodation',
    foodPreference === 'none' && 'Food',
  ].filter(Boolean);
  const hiddenRates = new Set([
    ...(transportPreference === 'none' ? ['fare', 'local'] : []),
    ...(accommodationPreference === 'none' ? ['room'] : []),
    ...(foodPreference === 'none' ? ['food'] : []),
  ]);
  const includedRates = Object.fromEntries(Object.entries(rates).filter(([key]) => !hiddenRates.has(key)));
  const [completed, setCompleted] = useState(0);
  const controller = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => controller.current?.abort(), []);
  const duration = 1 + (Date.parse(endDate) - Date.parse(startDate)) / 86400000;
  const dateError = !Number.isFinite(duration)
    ? 'Choose a departure date and an end date.'
    : duration < 1
      ? 'Your end date must be on or after departure.'
      : duration > 365
        ? 'Choose up to 365 days, including both departure and end dates.'
        : duration <= additionalDestinations.length
          ? 'Allow at least one day for each destination.'
          : '';
  const lastDate =
    startDate && Number.isFinite(Date.parse(startDate))
      ? new Date(Date.parse(startDate) + 364 * 86400000).toISOString().slice(0, 10)
      : undefined;
  const [groundedPlaces, setGroundedPlaces] = useState<PlaceItem[]>([]);
  const [savedTripId, setSavedTripId] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState(1);

  React.useEffect(() => {
    const id = Number(params.get('edit'));
    if (!user || !id) return;
    authFetch('/api/trips')
      .then((r) => r.json())
      .then(({ trips }) => {
        const t = trips.find((v: { id: number }) => v.id === id);
        if (!t) throw Error();
        setOriginCity(t.originCity);
        setDestinationName(t.destinationName);
        setStops((t.additionalDestinations || []).join('; '));
        setRoundTrip(Boolean(t.roundTrip));
        setStartDate(t.startDate);
        setEndDate(t.endDate);
        setAdults(t.adults);
        setChildren(t.children);
        setBudgetAmount(t.budgetAmount);
        setCurrency(t.currency);
        setRates(t.rates ?? {});
        setTravelType(t.travelType);
        setTransportPreference(t.transportPreference);
        setAccommodationPreference(t.accommodationPreference);
        setFoodPreference(t.foodPreference);
        setInterests(t.interests);
        setSpecialRequirements(t.specialRequirements || '');
      })
      .catch(() => setError('Could not load that trip.'));
  }, [user?.id]);
  const toggleInterest = (item: string) => {
    setPlan(null);
    setInterests((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]));
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (dateError) return;
    setCompleted(0);
    const abort = new AbortController();
    controller.current = abort;
    setPlan(null);
    setGenerating(true);
    setSavedTripId(null);

    try {
      const resp = await authFetch('/api/trips/generate', {
        signal: abort.signal,
        headers: { Accept: duration > 7 ? 'application/x-ndjson' : 'application/json' },
        method: 'POST',
        body: JSON.stringify({
          originCity,
          destinationName,
          additionalDestinations,
          roundTrip,
          startDate,
          endDate,
          adults,
          children,
          budgetAmount,
          rates: includedRates,
          currency,
          travelType,
          transportPreference,
          accommodationPreference,
          foodPreference,
          interests,
          specialRequirements,
          saveToAccount: false,
        }),
      });
      const data = await readPlan(resp, setCompleted);
      const result = data.itinerary;
      if (
        !result ||
        result.days.length !== duration ||
        result.days.some(
          (d, i) => d.dayNumber !== i + 1 || Date.parse(d.date) !== Date.parse(startDate) + i * 86400000,
        )
      ) {
        throw new Error('The itinerary did not cover every selected date. Please generate it again.');
      }
      if (
        result.budgetBreakdown.some((b) => excluded.includes(b.category)) ||
        result.budgetBreakdown.reduce((n, b) => n + b.projectedCost, 0) !== result.projectedTotal
      ) {
        throw new Error('The cost breakdown could not be verified. Please regenerate your trip.');
      }
      setDestinations(data.destinations ?? []);
      setShowRoute(false);
      setPlan(result);
      setGroundedPlaces(data.groundedPlaces ?? []);
      setSelectedDay(1);
    } catch (err: unknown) {
      if (!abort.signal.aborted) setError(messageFor(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveTrip = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!plan) return;
    setSaving(true);
    setError('');
    try {
      const resp = await authFetch('/api/trips', {
        method: 'POST',
        body: JSON.stringify({
          originCity,
          destinationName,
          additionalDestinations,
          roundTrip,
          startDate,
          endDate,
          adults,
          children,
          budgetAmount,
          rates: includedRates,
          currency,
          travelType,
          transportPreference,
          accommodationPreference,
          foodPreference,
          interests,
          specialRequirements,
          itinerary: plan,
        }),
      });
      await checkResponse(resp);
      const data = (await resp.json()) as { tripId?: number };
      if (!data.tripId)
        throw new Error('Could not confirm that the trip was saved. Check My Trips before retrying.');
      setSavedTripId(data.tripId);
    } catch (err: unknown) {
      setError(messageFor(err));
    } finally {
      setSaving(false);
    }
  };

  const results = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (plan) {
      results.current?.focus({ preventScroll: true });
      results.current?.scrollIntoView({ block: 'start' });
    }
  }, [plan]);
  function download(p: GeneratedPlan) {
    const lines = [
      p.title,
      route,
      startDate + ' to ' + endDate,
      adults + children + (adults + children === 1 ? ' traveller' : ' travellers'),
      p.summary,
      ...(excluded.length
        ? ['Self-arranged and excluded: ' + excluded.join(', ') + '. No budget reassigned.']
        : []),
      'Budget ' + currency + ' ' + budgetAmount,
      'Estimated expenses ' + currency + ' ' + p.projectedTotal,
      p.budgetWarning,
      ...p.budgetBreakdown.map((b) => b.category + ' ~ ' + currency + ' ' + b.projectedCost + ' ' + b.notes),
      ...p.days.flatMap((d) => [
        '',
        'Day ' + d.dayNumber + ' / ' + d.date + ' / ' + d.theme,
        d.weatherNote,
        ...(d.transfers || []),
        ...p.budgetBreakdown.map(
          (b) => b.category + ' estimate ' + currency + ' ' + b.dailyEstimates[d.dayNumber - 1],
        ),
        ...d.activities.map((a) =>
          [
            a.timeSlot,
            a.placeName || a.title,
            a.address,
            a.durationMinutes + ' min',
            a.estimatedCost,
            a.placeId
              ? 'https://www.openstreetmap.org/directions?to=' + a.latitude + '%2C' + a.longitude
              : '',
            a.notes,
            a.sourceAttribution,
          ]
            .filter(Boolean)
            .join(' - '),
        ),
      ]),
      '',
      ...p.practicalTips,
      ...p.alternatives,
    ];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    link.download = 'Voyanta-' + startDate + '.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const activeDayObj = useMemo(
    () => plan?.days.find((d) => d.dayNumber === selectedDay) || plan?.days[0] || null,
    [plan, selectedDay],
  );

  const dayMarkers = useMemo(() => {
    if (!activeDayObj) return [];
    return activeDayObj.activities
      .filter((a) => a.placeId != null && Number.isFinite(a.latitude) && Number.isFinite(a.longitude))
      .map((a, idx) => ({
        id: a.placeId ?? `day-${activeDayObj.dayNumber}-${idx}`,
        name: `${idx + 1}. ${a.placeId ? a.placeName : 'Destination center'}`,
        category: a.category,
        latitude: a.latitude,
        longitude: a.longitude,
        address: a.address,
      }));
  }, [activeDayObj]);

  const routePoints = useMemo(
    () => dayMarkers.map((m) => [m.latitude, m.longitude] as [number, number]),
    [dayMarkers],
  );

  const hero = destinations[0];
  const heroPhoto =
    hero?.imageUrl || groundedPlaces.find((p) => hero?.attractionIds.includes(p.id) && p.imageUrl)?.imageUrl;
  const [showRoute, setShowRoute] = useState(false);
  const routeRef = React.useRef<HTMLDivElement>(null);
  return (
    <div className="space-y-6">
      <div id="plan-form" className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">
              <Sparkles size={16} /> Personal itinerary
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">VOYANTA AI Trip Planner</h1>
            <p className="mt-1 text-sm text-slate-600">
              Choose your dates and what to include. We use verified listings and available forecasts, with
              local planning if Gemini is unavailable.
            </p>
          </div>
          {groundedPlaces.length > 0 && (
            <span className="text-xs font-medium text-blue-700">
              Grounded in {groundedPlaces.length} verified places
            </span>
          )}
        </div>

        <form
          onChange={() => {
            setPlan(null);
            setGroundedPlaces([]);
            setError('');
          }}
          inert={generating || saving}
          onSubmit={handleGenerate}
          className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-4"
        >
          <h2 className="plan-step md:col-span-4">
            <span>01</span>Route & dates
          </h2>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Starting Location</label>
            <LocationInput
              type="text"
              aria-label="Starting location"
              required
              value={originCity}
              onValue={(text) => {
                setOriginCity(text);
                setPlan(null);
                setGroundedPlaces([]);
                setError('');
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Destination</label>
            <LocationInput
              type="text"
              aria-label="Destination"
              required
              value={destinationName}
              onValue={(text) => {
                setDestinationName(text);
                setPlan(null);
                setGroundedPlaces([]);
                setError('');
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Departure Date</label>
            <input
              type="date"
              required
              aria-label="Departure date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {roundTrip ? 'Return Date' : 'End Date'}
            </label>
            <input
              type="date"
              required
              aria-label="End date"
              min={startDate}
              max={lastDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-4 rounded-xl bg-slate-50 p-3 grid gap-3 md:grid-cols-3 items-center">
            <label className="md:col-span-2 text-xs font-semibold text-slate-700">
              Additional destinations in order (optional, separate with semicolons)
              <LocationInput
                type="text"
                aria-label="Additional destinations"
                multipleStops
                value={stops}
                onValue={(text) => {
                  setStops(text);
                  setPlan(null);
                  setGroundedPlaces([]);
                  setError('');
                }}
                placeholder="Thekkady; Kumarakom"
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={roundTrip}
                onChange={(e) => setRoundTrip(e.target.checked)}
                className="size-4 accent-blue-700"
              />
              Round trip
            </label>
            <p className="md:col-span-3 break-words text-sm text-blue-800">{route}</p>
          </div>
          <h2 className="plan-step md:col-span-4">
            <span>02</span>Travellers & budget
          </h2>
          <div className="grid grid-cols-2 gap-2 md:col-span-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Adults</label>
              <input
                type="number"
                min={1}
                max={20}
                aria-label="Adults"
                value={adults}
                onChange={(e) => {
                  setAdults(Number(e.target.value));
                  if (travelType === 'solo' && Number(e.target.value) > 1) setTravelType('group');
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Children</label>
              <input
                type="number"
                min={0}
                max={20}
                aria-label="Children"
                value={children}
                onChange={(e) => {
                  setChildren(Number(e.target.value));
                  if (travelType === 'solo' && Number(e.target.value) > 0) setTravelType('group');
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 md:col-span-2">
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Total trip budget</label>
              <input
                type="number"
                min={50}
                max={2000000000}
                step={1}
                aria-label="Total trip budget"
                value={budgetAmount}
                onChange={(e) => setBudgetAmount(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Currency</label>
              <select
                aria-label="Currency"
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value);
                  setRates({});
                }}
                className="w-full rounded-xl border border-slate-200 px-2 py-2 text-sm"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="INR">INR (₹)</option>
                <option value="JPY">JPY</option>
                <option value="SGD">SGD</option>
              </select>
            </div>
          </div>

          <h2 className="plan-step md:col-span-4">
            <span>03</span>Travel preferences
          </h2>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Travel Style</label>
            <select
              aria-label="Travel style"
              value={travelType}
              onChange={(e) => {
                setTravelType(e.target.value);
                if (e.target.value === 'solo') {
                  setAdults(1);
                  setChildren(0);
                } else if (e.target.value === 'group' && adults + children === 1) setAdults(2);
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="cultural">Cultural &amp; Heritage</option>
              <option value="family">Family Vacation</option>
              <option value="couple">Couple Getaway</option>
              <option value="group">Group Trip</option>
              <option value="solo">Solo Explorer</option>
              <option value="adventure">Nature &amp; Adventure</option>
              <option value="luxury">Relaxed Luxury</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Transport</label>
            <select
              aria-label="Transport"
              value={transportPreference}
              onChange={(e) => setTransportPreference(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="none">None — Self-arranged</option>
              <option value="car">Own vehicle</option>
              <option value="bus">Bus</option>
              <option value="train">Train</option>
              <option value="flight">Flight</option>
              <option value="taxi_rideshare">Taxi</option>
              <option value="flexible">Flexible</option>
              <option value="public_transit">Public transit & walking</option>
              <option value="rental_car">Rental car</option>
              <option value="rail">Scenic rail</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Accommodation</label>
            <select
              aria-label="Accommodation"
              value={accommodationPreference}
              onChange={(e) => setAccommodationPreference(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="none">None — Self-arranged</option>
              <option value="budget_hotel">Budget hotel</option>
              <option value="hotel">Standard hotel</option>
              <option value="luxury_hotel">Luxury hotel</option>
              <option value="homestay">Homestay</option>
              <option value="hostel">Hostel</option>
              <option value="resort">Resort</option>
              <option value="boutique">Boutique stay</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Food Preference</label>
            <select
              aria-label="Food preference"
              value={foodPreference}
              onChange={(e) => setFoodPreference(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="none">None — Self-arranged</option>
              <option value="budget_meals">Budget meals</option>
              <option value="vegetarian">Vegetarian</option>
              <option value="non_vegetarian">Non-vegetarian</option>
              <option value="local">Local cuisine</option>
              <option value="fine_dining">Premium dining</option>
              <option value="flexible">Flexible</option>
              <option value="vegan">Vegan</option>
              <option value="halal">Halal</option>
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Special Requirements / Accessibility
            </label>
            <input
              type="text"
              maxLength={500}
              aria-label="Special requirements"
              value={specialRequirements}
              onChange={(e) => setSpecialRequirements(e.target.value)}
              placeholder="Stroller-friendly routes, step-free access, slower pace..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div className="md:col-span-4">
            <div className="mb-1.5 text-xs font-semibold text-slate-700">Interests · optional</div>
            <div className="flex flex-wrap gap-2">
              {Array.from(new Set([...INTEREST_OPTIONS, ...interests])).map((item) => {
                const active = interests.includes(item);
                return (
                  <button
                    key={item}
                    aria-pressed={active}
                    type="button"
                    onClick={() => toggleInterest(item)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="md:col-span-4 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-800" role="status">
            {excluded.length
              ? 'Self-arranged · ' +
                excluded.join(', ') +
                '. Excluded from recommendations and costs. Unused funds stay unallocated.'
              : 'Choose None for any service you arrange yourself. Its cost will be excluded without increasing other allowances.'}
          </p>
          <details className="md:col-span-4 rounded-xl bg-slate-50 p-4 text-sm">
            <summary className="cursor-pointer font-semibold">Adjust estimated costs ({currency})</summary>
            <p className="mt-2 text-xs text-slate-600">
              Enter your own rates or leave blank for illustrative allowances. Each traveler counts equally.
              {accommodationPreference !== 'none' && ' Rooms assume two travellers.'}
              {transportPreference !== 'none' && ' Enter an average fare per leg.'}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(RATE_FIELDS)
                .filter(([key]) => !hiddenRates.has(key))
                .map(([key, label]) => (
                  <label className="text-xs font-medium" key={key}>
                    {label}
                    <input
                      className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                      type="number"
                      min={0}
                      max={10000000}
                      placeholder="Automatic"
                      value={rates[key] ?? ''}
                      onChange={(e) => {
                        const next = { ...rates };
                        if (e.target.value === '') delete next[key];
                        else next[key] = Number(e.target.value);
                        setRates(next);
                      }}
                    />
                  </label>
                ))}
            </div>
          </details>
          <div className="md:col-span-4 flex flex-wrap gap-3 items-center justify-between pt-2">
            {dateError ? (
              <p role="alert" className="text-sm text-red-700">
                {dateError}
              </p>
            ) : (
              <p className="text-sm font-semibold text-slate-700">
                {duration} {duration === 1 ? 'day' : 'days'} &middot; {duration - 1}{' '}
                {duration === 2 ? 'night' : 'nights'}
              </p>
            )}
            <button
              type="submit"
              disabled={generating || !!dateError}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>{generating ? 'Building Grounded Itinerary...' : 'Generate itinerary'}</span>
            </button>
          </div>
        </form>
        {generating && (
          <div role="status" className="mt-4 text-sm text-slate-700">
            <div className="flex justify-between gap-3">
              <span>
                {duration > 7
                  ? 'Planning in batches · ' + completed + ' of ' + duration + ' days'
                  : 'Checking places, routes and costs…'}
              </span>
              <button className="link" onClick={() => controller.current?.abort()}>
                Cancel
              </button>
            </div>
            <progress className="mt-2 w-full" value={duration > 7 ? completed : undefined} max={duration} />
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {plan && (
        <div className="space-y-6">
          {/* Itinerary Header */}
          <section
            ref={results}
            tabIndex={-1}
            aria-label="Generated itinerary"
            className="rounded-2xl border border-slate-200 bg-white p-6"
          >
            <div className="trip-hero">
              <button
                type="button"
                aria-label="Open destination guide"
                className="hero-photo-link"
                onClick={() =>
                  navigate('/destinations?q=' + encodeURIComponent(hero?.name || destinationName))
                }
              >
                <PlaceVisual
                  title={hero?.name || destinationName}
                  imageUrl={heroPhoto}
                  category="destination"
                  large
                  className="trip-cover"
                />
              </button>
              <div>
                <span>
                  {duration} {duration === 1 ? 'day' : 'days'} · {adults + children}{' '}
                  {adults + children === 1 ? 'traveller' : 'travellers'}
                </span>
                <h2>{hero?.name || destinationName}</h2>
                <p>{route}</p>
                {hero?.imageSourceUrl && (
                  <a
                    className="text-xs underline"
                    href={hero.imageSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Photo · {hero.imageCredit || 'Source'}
                  </a>
                )}
              </div>
            </div>
            <div className="plan-tools">
              <button
                onClick={() => {
                  document.getElementById('plan-form')?.scrollIntoView();
                  document
                    .querySelector<HTMLInputElement>('[aria-label="Starting location"]')
                    ?.focus({ preventScroll: true });
                }}
              >
                Edit preferences
              </button>
              <button
                disabled={saving}
                onClick={() => document.querySelector<HTMLFormElement>('#plan-form form')?.requestSubmit()}
              >
                Regenerate plan
              </button>
              <button
                onClick={() => {
                  setShowRoute(true);
                  routeRef.current?.scrollIntoView({ block: 'center' });
                  routeRef.current?.focus({ preventScroll: true });
                }}
              >
                View route
              </button>
              <button onClick={() => download(plan)}>Download itinerary</button>
            </div>
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <Calendar className="h-3.5 w-3.5 text-blue-700" />
                  <span className="font-mono">
                    {startDate} → {endDate}
                  </span>
                  <span>·</span>
                  <Users className="h-3.5 w-3.5 text-blue-700" />
                  <span>
                    {adults} {adults === 1 ? 'adult' : 'adults'}
                    {children > 0 ? `, ${children} children` : ''}
                  </span>
                  <span>·</span>
                  <span>{travelType} trip</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{plan.summary}</p>
              </div>

              <div className="shrink-0">
                {savedTripId ? (
                  <button
                    type="button"
                    onClick={() => navigate('/trips?id=' + savedTripId)}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white"
                  >
                    <BookmarkCheck className="h-4 w-4" />
                    <span>Saved! View in My Trips</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSaveTrip}
                    disabled={saving}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <BookmarkCheck className="h-4 w-4" />
                    )}
                    <span>Save Trip to My Trips</span>
                  </button>
                )}
              </div>
            </div>

            <div className="totals">
              <div>
                Trip budget
                <strong>
                  {currency} {budgetAmount.toLocaleString()}
                </strong>
              </div>
              <div>
                Estimated group expenses
                <strong>
                  {currency} {plan.projectedTotal.toLocaleString()}
                </strong>
              </div>
              <div className={plan.projectedTotal <= budgetAmount ? 'surplus' : 'deficit'}>
                {plan.projectedTotal <= budgetAmount ? 'Estimated budget remaining' : 'Estimated shortfall'}
                <strong>
                  {currency} {Math.abs(budgetAmount - plan.projectedTotal).toLocaleString()}
                </strong>
              </div>
            </div>
            <p className="text-xs text-slate-600">
              Includes 10% contingency on included costs. Allowances are illustrative or entered by you.
              Currency changes do not convert prices.
              {!!excluded.length && (
                <strong className="block mt-2 text-blue-700">
                  Self-arranged and excluded · {excluded.join(', ')}. No funds redistributed.
                </strong>
              )}
            </p>
            {plan.budgetWarning && (
              <div role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                <strong>{plan.budgetWarning}</strong>
                <p className="mt-1">{plan.alternatives[0]}</p>
              </div>
            )}
          </section>

          <TripHighlights destinations={destinations} places={groundedPlaces} days={plan.days} />
          {/* Day Selector + Interactive Route Map + Activities */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
                {plan.days.length > 14 ? (
                  <div className="flex flex-wrap w-full items-center justify-between gap-2 p-2 text-sm">
                    <button
                      disabled={selectedDay === 1}
                      className="link"
                      onClick={() => setSelectedDay(selectedDay - 1)}
                    >
                      Previous day
                    </button>
                    <select
                      aria-label="Itinerary day"
                      className="rounded-lg border p-2"
                      value={selectedDay}
                      onChange={(e) => setSelectedDay(Number(e.target.value))}
                    >
                      {plan.days.map((d) => (
                        <option key={d.dayNumber} value={d.dayNumber}>
                          Day {d.dayNumber} / {d.date}
                        </option>
                      ))}
                    </select>
                    <button
                      className="link"
                      disabled={selectedDay === plan.days.length}
                      onClick={() => setSelectedDay(selectedDay + 1)}
                    >
                      Next day
                    </button>
                  </div>
                ) : (
                  plan.days.map((d) => (
                    <button
                      key={d.dayNumber}
                      type="button"
                      aria-pressed={selectedDay === d.dayNumber}
                      onClick={() => setSelectedDay(d.dayNumber)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selectedDay === d.dayNumber
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      Day {d.dayNumber}
                    </button>
                  ))
                )}
              </div>

              {activeDayObj && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="border-b border-slate-100 pb-3">
                    <div className="font-mono text-xs text-blue-700">{activeDayObj.date}</div>
                    <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900">
                      Day {activeDayObj.dayNumber}: {activeDayObj.theme}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      Weather · {activeDayObj.weatherNote || 'No forecast available for this date.'}
                    </p>
                  </div>
                  <details className="mt-3 text-sm text-slate-700">
                    <summary className="cursor-pointer font-semibold">
                      {plan.budgetBreakdown[0]?.daily.length
                        ? 'Daily spending targets'
                        : 'Daily estimated expenses'}
                    </summary>
                    <p className="text-xs mt-2">
                      Group estimates for this date. Confirm actual prices before booking.
                    </p>
                    {plan.budgetBreakdown.map((b) => (
                      <div className="flex justify-between mt-2" key={b.category}>
                        <span>
                          {b.category}
                          <span className="block text-xs text-slate-500">
                            Estimate {currency} {b.dailyEstimates[selectedDay - 1].toLocaleString()}
                          </span>
                        </span>
                        {b.daily.length > 0 && (
                          <strong className="text-right">Target {b.daily[selectedDay - 1]}</strong>
                        )}
                      </div>
                    ))}
                  </details>
                  <div className="timeline mt-4 space-y-4">
                    {['morning', 'afternoon', 'evening', 'stay'].map((slot) => {
                      const act = activeDayObj.activities.find((a) => a.timeSlot === slot);
                      const venue = groundedPlaces.find((p) => p.id === act?.placeId);
                      if (!act) {
                        if (slot === 'stay') return null;
                        const transfer = activeDayObj.transfers?.find((t) =>
                          slot === 'morning'
                            ? t.startsWith('Depart')
                            : slot === 'evening' && t.startsWith('Return'),
                        );
                        return (
                          <div key={slot} className="rounded-xl bg-slate-50 p-4 text-sm">
                            <strong className="block text-xs uppercase text-blue-700">{slot}</strong>
                            {transfer || 'Free time · explore at your own pace'}
                          </div>
                        );
                      }
                      return (
                        <div key={slot} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          {venue && <VenuePhoto place={venue} className="h-36 w-full rounded-lg mb-3" />}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold uppercase tracking-wide text-blue-700">
                              {act.timeSlot} · {act.category}
                            </span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              ~{act.durationMinutes || 90} min · {act.estimatedCost || 'Estimate unconfirmed'}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                            <h4 className="min-w-0 break-words font-display text-base font-bold text-slate-900">
                              {act.placeId ? act.placeName : act.title}
                            </h4>
                            {act.placeId && (
                              <button
                                type="button"
                                onClick={() => navigate(`/place/${act.placeId}`)}
                                className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
                              >
                                Open Place Profile →
                              </button>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-700">{act.notes}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            {act.address && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3" />
                                {act.address}
                              </span>
                            )}
                            <span>Listing source · {act.sourceAttribution}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {activeDayObj && (
                <DayServices
                  day={activeDayObj}
                  places={groundedPlaces}
                  stay={accommodationPreference !== 'none' && selectedDay < duration}
                  food={foodPreference !== 'none'}
                  transport={transportPreference}
                />
              )}
            </div>

            <div className="space-y-5 lg:col-span-5">
              <div ref={routeRef} tabIndex={-1} className="trip-section">
                <h3 className="mb-3">
                  <MapPin size={17} />
                  Day {selectedDay} route
                </h3>
                {!showRoute ? (
                  <button className="link mt-2" onClick={() => setShowRoute(true)}>
                    Open day map
                  </button>
                ) : dayMarkers.length === 0 ? (
                  <p className="text-sm">No mapped stops for this day.</p>
                ) : (
                  <InteractiveMap
                    center={
                      activeDayObj?.activities[0]
                        ? [activeDayObj.activities[0].latitude, activeDayObj.activities[0].longitude]
                        : [10.08916667, 77.05972222]
                    }
                    zoom={13}
                    heightClass="h-[360px]"
                    markers={dayMarkers}
                    routePoints={transportPreference === 'none' ? undefined : routePoints}
                    onSelectMarker={(id) => {
                      if (typeof id === 'number') navigate(`/place/${id}`);
                    }}
                  />
                )}
              </div>
              <ExpenseChart lines={plan.budgetBreakdown} total={plan.projectedTotal} currency={currency} />
              {/* Practical Tips & Alternatives */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs">
                <h3 className="font-display text-base font-bold text-slate-900">Practical Travel Tips</h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-slate-700">
                  {plan.practicalTips.map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
                {plan.alternatives.length > 0 && (
                  <>
                    <h4 className="mt-4 font-display text-sm font-bold text-slate-900">
                      Budget & backup options
                    </h4>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-600">
                      {plan.alternatives.map((alt, i) => (
                        <li key={i}>{alt}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
