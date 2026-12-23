import { useState } from 'react';
import { BedDouble, Clock, Compass, MapPin, Utensils, Wallet } from 'lucide-react';
import type { DestinationItem, PlaceItem, ItineraryDay } from '../types/voyanta';
import { LocationActions } from './LocationActions';
import { VenuePhoto } from './PlaceVisual';

import { illustrated } from './Journey';
import { useAuth } from '../context/AuthContext';

export type TripDestination = Pick<
  DestinationItem,
  'name' | 'seasonTag' | 'stateRegion' | 'imageUrl' | 'imageCredit' | 'imageSourceUrl' | 'providerSource'
> & {
  attractionIds: number[];
  startDate: string;
  endDate: string;
};

export function TripHighlights({
  destinations,
  places,
  days,
}: {
  destinations: TripDestination[];
  places: PlaceItem[];
  days: ItineraryDay[];
}) {
  const [index, select] = useState(0);
  const destination = destinations[index];
  const { navigate } = useAuth();
  if (!destination) return null;
  const visits = days
    .filter((d) => d.date >= destination.startDate && d.date <= destination.endDate)
    .flatMap((d) => d.activities);
  const sights = destination.attractionIds
    .map((id) => places.find((p) => p.id === id))
    .filter((p): p is PlaceItem => !!p?.isVerified);
  return (
    <section className="trip-highlights" aria-label="Destination highlights">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="eyebrow">
            <Compass size={16} />
            Explore {destination.name}
          </div>
          <h3 className="text-xl font-bold">Must-visit attractions</h3>
        </div>
        {destinations.length > 1 && (
          <select
            aria-label="Destination highlights"
            className="max-w-full rounded-xl border border-slate-200 p-2"
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {destinations.map((d, i) => (
              <option key={d.name} value={i}>
                {d.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="my-2 text-sm text-slate-600">
        Best time to visit ·{' '}
        {destination.stateRegion === 'Kerala' ? (
          <a
            className="link"
            href="https://www.keralatourism.org/faq/20-things-to-know-before-you-visit-kerala"
            target="_blank"
            rel="noreferrer"
          >
            November to February (Kerala Tourism)
          </a>
        ) : (
          destination.seasonTag || 'Seasonal information unavailable'
        )}
      </p>
      {sights.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-4 text-sm">
          No verified attraction listings nearby. Try another destination or check again later.
        </p>
      ) : (
        <div className="trip-sights">
          {sights.slice(0, 3).map((p, position) => {
            const visit = visits.find((a) => a.placeId === p.id);
            return (
              <article
                key={p.id}
                className="group photo-card"
                onClick={(e) => {
                  if (!(e.target as Element).closest('button,a,details,dialog')) navigate('/place/' + p.id);
                }}
              >
                <VenuePhoto place={p} position={position} />
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <span className="text-xs text-slate-500">
                    {p.primaryProvider === 'wikipedia' ? '' : p.primaryProvider + ' · '}
                    {p.city || destination.name}
                  </span>
                  <h4 className="font-bold">{p.name}</h4>
                  {p.description?.trim() && (
                    <p className="line-clamp-3 text-sm text-slate-600">{p.description}</p>
                  )}
                  <p className="text-xs text-slate-600">
                    <MapPin className="inline" size={14} /> {p.address || p.city || destination.name}
                    {p.distanceKm != null && (
                      <>
                        {' '}
                        · {p.distanceKm.toFixed(1)} km from {destination.name} centre, straight line
                      </>
                    )}
                  </p>
                  {visit && (
                    <p className="text-xs">
                      <Clock className="inline" size={14} /> Suggested visit · {visit.durationMinutes} min
                    </p>
                  )}
                  <details className="text-xs">
                    <summary className="cursor-pointer font-semibold">Hours &amp; admission</summary>
                    <p className="mt-2">{p.openingHours || 'Opening hours unavailable'}</p>
                    <p>{visit?.estimatedCost || p.entryFee || 'Entry fee unavailable'}</p>
                  </details>
                  <div className="mt-auto flex flex-wrap justify-between gap-2 pt-2 text-sm">
                    <button className="link" onClick={() => navigate('/place/' + p.id)}>
                      Place guide
                    </button>
                    <LocationActions point={p} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {sights.length > 3 && (
        <button
          className="link mt-3 text-sm"
          onClick={() => navigate('/things-to-do?q=' + encodeURIComponent(destination.name))}
        >
          Explore more in {destination.name} →
        </button>
      )}
    </section>
  );
}

export function DayServices({
  day,
  places,
  stay,
  food,
  transport,
}: {
  day: ItineraryDay;
  places: PlaceItem[];
  stay: boolean;
  food: boolean;
  transport: string;
}) {
  const { navigate } = useAuth();
  const groups = [
    {
      title: 'Recommended accommodation',
      Icon: BedDouble,
      enabled: stay,
      categories: ['hotel', 'homestay', 'resort', 'hostel'],
    },
    {
      title: 'Recommended dining',
      Icon: Utensils,
      enabled: food,
      categories: ['food', 'restaurant', 'cafe'],
    },
  ];
  return (
    <div className="space-y-3">
      {transport !== 'none' && (
        <div className="trip-section">
          <h3>Transportation</h3>
          <p className="mt-1 text-sm capitalize">
            {({ car: 'Own vehicle', taxi_rideshare: 'Taxi' } as Record<string, string>)[transport] ||
              transport.replaceAll('_', ' ')}
          </p>
          {day.transfers
            ?.filter((note) =>
              day.activities.some((a) => a.timeSlot === (note.startsWith('Depart') ? 'morning' : 'evening')),
            )
            .map((note) => (
              <p className="mt-2 text-sm text-slate-600" key={note}>
                {note}
              </p>
            ))}
        </div>
      )}
      {groups.map(({ title, Icon, enabled, categories }) => {
        if (!enabled) return null;
        const activity = day.activities.find((a) => categories.includes(a.category));
        const venue = places.find((p) => p.isVerified && p.id === activity?.placeId);
        const p = venue && illustrated(venue);
        const url = p?.bookingUrl || p?.officialUrl || p?.website;
        return (
          <div key={title} className="trip-section">
            <h3>
              <Icon size={17} />
              {title}
            </h3>
            {p ? (
              <div className="mt-3 grid gap-3">
                <VenuePhoto place={p} className="h-32 w-full rounded-xl" />
                <div className="space-y-1 text-sm">
                  <button className="link text-left" onClick={() => navigate('/place/' + p.id)}>
                    {p.name}
                  </button>
                  <p>
                    {p.cuisine || p.stayType || p.category} · {p.city}
                  </p>
                  <p className="text-xs text-slate-600">
                    {p.primaryProvider === 'wikipedia' ? '' : p.primaryProvider + ' · '}
                    {p.priceInfo || 'Price unavailable'}
                    <span className="block mt-1">
                      {title === 'Recommended dining'
                        ? 'Confirm dietary needs with the venue.'
                        : 'Confirm room type and rates directly.'}
                    </span>
                  </p>
                  <LocationActions point={p} />
                  {url && /^https?:\/\//i.test(url) && (
                    <a href={url} className="link" target="_blank" rel="noreferrer">
                      {p.bookingUrl ? 'Check availability' : 'Venue website'} ↗
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-600">No verified match for this day.</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

const palette = ['#007b72', '#d9a449', '#27506b', '#8873ac', '#6a9da1'];
type Expense = { category: string; projectedCost: number; estimatedRange: string; notes: string };
export function ExpenseChart({
  lines,
  total,
  currency,
}: {
  lines: Expense[];
  total: number;
  currency: string;
}) {
  const [focus, select] = useState(0);
  const item = lines[focus] || lines[0];
  const share = (cost: number) => (total ? (cost * 100) / total : 0);
  return (
    <section className="trip-section" aria-label="Estimated expenses">
      <h3>
        <Wallet size={17} />
        Estimated expenses · {currency}
      </h3>
      <p className="mt-2 text-xs text-slate-600">
        Select a category to see the calculation. Amounts are estimates for the whole group.
      </p>
      {total > 0 ? (
        <div className="costs" aria-hidden="true">
          {lines.map((b, i) => (
            <span key={b.category} style={{ width: share(b.projectedCost) + '%', background: palette[i] }} />
          ))}
        </div>
      ) : (
        <p className="my-3 text-sm">
          No projected spending. A zero allowance does not confirm free admission.
        </p>
      )}
      {lines.map((b, i) => (
        <button key={b.category} className="expense-row" onClick={() => select(i)} aria-pressed={item === b}>
          <span>
            <i className="cost-key" style={{ background: palette[i] }} />
            {b.category}
          </span>
          <span>{share(b.projectedCost).toFixed(1)}%</span>
          <strong>{b.projectedCost.toLocaleString()}</strong>
        </button>
      ))}
      {item && (
        <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700" aria-live="polite">
          {item.notes}
        </p>
      )}
    </section>
  );
}
