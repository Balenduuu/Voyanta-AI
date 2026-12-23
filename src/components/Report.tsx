import { useState } from 'react';
import type { TripRecord } from '../types/voyanta';
import { authFetch } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
export function Report({ trip }: { trip: TripRecord }) {
  const { navigate } = useAuth();
  const [message, notify] = useState('');
  const excluded = [
    trip.transportPreference === 'none' && 'Transportation',
    trip.accommodationPreference === 'none' && 'Accommodation',
    trip.foodPreference === 'none' && 'Food',
  ].filter(Boolean);
  const exclusionNote = excluded.length
    ? 'Self-arranged and excluded: ' + excluded.join(', ') + '. No budget reassigned.'
    : '';
  const total =
    trip.budgetBreakdown.length && trip.budgetBreakdown.every((b) => b.projectedCost != null)
      ? trip.budgetBreakdown.reduce((sum, b) => sum + (b.projectedCost ?? 0), 0)
      : null;
  const summary = [
    trip.title,
    [
      trip.originCity,
      trip.destinationName,
      ...(trip.additionalDestinations || []),
      ...(trip.roundTrip ? [trip.originCity] : []),
    ].join(' \u2192 '),
    trip.startDate + ' – ' + trip.endDate,
    ...trip.days.map((d) => d.date + ' · ' + d.activities.map((a) => a.title).join(' / ')),
  ].join('\n');
  const text = [
    trip.title,
    trip.summary,
    exclusionNote,
    ...(total == null
      ? []
      : [
          'Group estimate ' +
            trip.currency +
            ' ' +
            total +
            ' / budget ' +
            trip.currency +
            ' ' +
            trip.budgetAmount,
        ]),
    trip.startDate + ' – ' + trip.endDate,
    ...trip.days.flatMap((d) => [
      '',
      d.date + ' · ' + d.theme,
      d.weatherNote,
      ...(d.transfers || []),
      ...trip.budgetBreakdown.map((b) =>
        [
          b.category,
          b.daily?.[d.dayNumber - 1] && 'target ' + b.daily[d.dayNumber - 1],
          b.dailyEstimates && 'estimate ' + trip.currency + ' ' + b.dailyEstimates[d.dayNumber - 1],
        ]
          .filter(Boolean)
          .join(' '),
      ),
      ...d.activities.map((a) =>
        [
          a.timeSlot,
          a.title,
          a.address,
          a.durationMinutes + ' min',
          a.estimatedCost,
          a.notes,
          a.sourceAttribution,
        ].join(' | '),
      ),
    ]),
    '',
    ...trip.budgetBreakdown.map(
      (b) =>
        b.category +
        (b.estimatedRange ? ' target ' + b.estimatedRange : '') +
        (b.projectedCost != null ? ' / estimate ' + trip.currency + ' ' + b.projectedCost : '') +
        ' ' +
        b.notes,
    ),
    ...trip.practicalTips,
  ].join('\n');
  return (
    <div className="space-y-3 mb-4">
      <h2 className="text-xl font-bold">{trip.title}</h2>
      <p className="text-sm">{trip.summary}</p>
      {exclusionNote && <p className="text-sm text-blue-700">{exclusionNote}</p>}
      {total != null && (
        <p className="text-sm font-semibold">
          Group estimate {trip.currency} {total.toLocaleString()} / budget {trip.currency}{' '}
          {trip.budgetAmount.toLocaleString()}
        </p>
      )}
      <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <summary className="font-semibold cursor-pointer">Estimated budget & travel tips</summary>
        <p className="mt-2 text-xs text-slate-600">
          Group estimates use planning allowances. Confirm costs before booking.
        </p>
        {trip.budgetBreakdown.map((b, i) => (
          <div key={i} className="flex justify-between gap-3 py-2 border-b border-slate-100">
            <span>
              {b.category}
              {b.projectedCost != null && (
                <span className="block text-xs">
                  Estimate {trip.currency} {b.projectedCost.toLocaleString()}
                </span>
              )}
            </span>
            <strong>{b.estimatedRange}</strong>
          </div>
        ))}
        <ul className="mt-3 list-disc pl-4 space-y-2">
          {trip.practicalTips.map((tip, i) => (
            <li key={i}>{tip}</li>
          ))}
        </ul>
      </details>
      <div className="flex gap-4 flex-wrap">
        <button
          className="link"
          onClick={async () => {
            const title = prompt('Trip title', trip.title);
            if (!title) return;
            const r = await authFetch('/api/trips/' + trip.id, {
              method: 'PATCH',
              body: JSON.stringify({ title }),
            }).catch(() => null);
            if (!r) return notify('Network unavailable. Please retry.');
            if (r.ok) location.assign('/trips?id=' + trip.id);
            else notify('Enter 2 to 160 characters.');
          }}
        >
          Rename
        </button>
        <button className="link" onClick={() => navigate('/planner?edit=' + trip.id)}>
          Edit & regenerate a copy
        </button>
        <button
          className="link"
          onClick={() => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
            a.download = 'voyanta-' + trip.id + '.txt';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          }}
        >
          Download itinerary
        </button>
        <button
          className="link"
          onClick={async () => {
            try {
              if (navigator.share) await navigator.share({ text: summary });
              else {
                await navigator.clipboard.writeText(summary);
                notify('Summary copied');
              }
            } catch {
              notify('Sharing cancelled or unavailable.');
            }
          }}
        >
          Share summary
        </button>
      </div>
      <p role="status">{message}</p>
    </div>
  );
}
