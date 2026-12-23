import { illustrated, matchedPhotos, photoUrl } from '../lib/photography';
import { LocationActions, PhotoDialog } from '../components/LocationActions';
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  CloudSun,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Sparkles,
  Star,
} from 'lucide-react';
import { InteractiveMap } from '../components/InteractiveMap.tsx';
import { NearbySections } from '../components/DiscoveryGrid';
import { PlaceVisual } from '../components/PlaceVisual.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { SavePlace } from '../components/SavePlace';
import type { BestTimeAnalysis, PlaceItem, WeatherForecast } from '../types/voyanta.ts';

interface PlaceDetailPayload {
  place: PlaceItem;
  sources: Array<{
    providerName: string;
    providerPlaceId: string;
    sourceUrl: string | null;
  }>;
  photographs: Array<{
    id: number;
    url: string;
    caption: string;
    credit: string;
    license: string;
  }>;
  reviews: Array<{
    id: number;
    rating: number;
    title: string;
    comment: string;
    visitDate: string;
    authorName: string;
    createdAt: string;
  }>;
  nearby: PlaceItem[];
  weather: WeatherForecast | null;
}

export const PlaceDetailPage: React.FC<{ placeId: number }> = ({ placeId }) => {
  const { user, navigate, setAuthModalOpen } = useAuth();
  useEffect(() => {
    if (user) authFetch('/api/recent/' + placeId, { method: 'POST' }).catch(() => {});
  }, [placeId, user?.id]);
  const [data, setData] = useState<PlaceDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bestTime, setBestTime] = useState<BestTimeAnalysis | null>(null);
  const [analyzingTime, setAnalyzingTime] = useState(false);
  const [travelDate, setTravelDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [slide, setSlide] = useState<string | null>(null);
  const [nearMap, setNearMap] = useState(false);
  // Review form
  const [visitDate, setVisitDate] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revComment, setRevComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setData(null);
    setError('');
    setSlide(null);
    setNearMap(false);
    setBestTime(null);
    authFetch(`/api/places/${placeId}`)
      .then(async (r) => {
        const json = (await r.json()) as PlaceDetailPayload & {
          error?: string;
        };
        if (!r.ok) throw new Error(json.error || 'Place not found.');
        return json;
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load place.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [placeId]);

  const handleAnalyzeBestTime = async () => {
    setError('');
    setAnalyzingTime(true);
    try {
      const resp = await authFetch(`/api/places/${placeId}/best-time`, {
        method: 'POST',
        body: JSON.stringify({ travelDate }),
      });
      const json = (await resp.json()) as {
        analysis?: BestTimeAnalysis;
        error?: string;
      };
      if (!resp.ok || !json.analysis) throw new Error(json.error || 'Analysis failed.');
      setBestTime(json.analysis);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not analyze visiting time.');
    } finally {
      setAnalyzingTime(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setError('');
    setSubmittingReview(true);
    try {
      const resp = await authFetch(`/api/places/${placeId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({
          rating: revRating,
          title: revTitle,
          comment: revComment,
          visitDate: visitDate || undefined,
        }),
      });
      const json = (await resp.json()) as {
        review?: PlaceDetailPayload['reviews'][0];
        error?: string;
      };
      if (!resp.ok || !json.review) throw new Error(json.error || 'Review submission failed.');
      setData((prev) => (prev ? { ...prev, reviews: [json.review!, ...prev.reviews] } : prev));
      setVisitDate('');
      setRevTitle('');
      setRevComment('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to post review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-24 text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-700" />
        Loading verified place profile...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error || 'Place not found.'}
      </div>
    );
  }

  const place = illustrated(data.place);
  const { sources, photographs, reviews, nearby, weather } = data;
  const directUrl = ['hotel', 'resort', 'homestay'].includes(place.category)
    ? place.bookingUrl
    : place.website;
  const osmDir = `https://www.openstreetmap.org/directions?to=${place.latitude}%2C${place.longitude}`;
  const gallery = [
    ...matchedPhotos(place).map((p) => ({
      url: p.src,
      caption: p.title,
      credit: p.credit,
      license: p.license,
    })),
    ...photographs,
  ].filter(
    (p, i, list) =>
      photoUrl(p.url) && p.url !== place.imageUrl && list.findIndex((q) => q.url === p.url) === i,
  );
  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigate('/explore')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to Explorer</span>
      </button>

      {error && <p role="alert">{error}</p>}
      {/* Hero Card */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <PlaceVisual
              imageUrl={place.imageUrl}
              title={place.name}
              category={place.category}
              credit={place.imageCredit}
              className="h-72 w-full lg:h-full lg:min-h-[340px]"
              large
              showCredit
            />
          </div>

          <div className="flex flex-col justify-between p-6 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-semibold capitalize text-blue-700">
                  {place.stayType || (place.category === 'homestay' ? 'Guest stay' : place.category)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{[place.city, place.country].filter(Boolean).join(', ') || 'Map location'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Sources{' '}
                  {sources.map((s) => (
                    <a
                      className="underline mr-2"
                      key={s.providerPlaceId}
                      href={s.sourceUrl || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {s.providerName}
                    </a>
                  ))}
                </span>
              </div>

              <h1 className="mt-2 font-display text-2xl font-bold text-slate-900 sm:text-3xl">
                {place.name}
              </h1>
              {place.retrievedAt && (
                <p className="mt-2 text-xs text-slate-500">
                  Retrieved {new Date(place.retrievedAt).toLocaleString()}
                </p>
              )}
              {place.menuUrl && (
                <a className="link" target="_blank" rel="noreferrer" href={place.menuUrl}>
                  View menu
                </a>
              )}
              {place.rating != null && (
                <p className="flex gap-2 items-center text-sm">
                  <Star size={15} /> {place.rating} / 5
                </p>
              )}

              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                {place.description ||
                  'No description is available. Confirm opening hours and access with the venue.'}
              </p>

              <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs sm:grid-cols-2">
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <div>
                    <div className="font-semibold text-slate-800">Address &amp; Coordinates</div>
                    <div className="text-slate-600">
                      {place.address || 'Street address not supplied by provider'}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {place.latitude.toFixed(5)}, {place.longitude.toFixed(5)}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <div>
                    <div className="font-semibold text-slate-800">Opening Hours</div>
                    <div className="text-slate-600">
                      {place.openingHours || 'Not supplied by connected provider — verify locally'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Phone className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <div>
                    <div className="font-semibold text-slate-800">Phone</div>
                    <div className="font-mono text-slate-600">{place.phone || 'Not supplied'}</div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                  <div>
                    <div className="font-semibold text-slate-800">Entry Fee / Price Info</div>
                    <div className="text-slate-600">
                      {place.entryFee || place.priceInfo || 'Not supplied — check official website'}
                    </div>
                  </div>
                </div>
              </div>

              {place.facilities && place.facilities.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Supplied facilities:</span>
                  <span>{place.facilities.map((item) => item.replaceAll('_', ' ')).join(' · ')}</span>
                </div>
              )}
            </div>

            {place.cuisine && (
              <p className="mt-4 font-semibold text-sm">
                {place.cuisine.replaceAll('_', ' ').replaceAll(';', ', ')}
              </p>
            )}
            {place.menuItems && (
              <p className="mt-2 text-sm text-slate-600">
                Published selections include {place.menuItems.join(', ')}. Confirm daily availability, prices
                and allergens directly.
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
              {place.photoSource && (
                <a
                  className="link text-xs"
                  href={place.photoSource}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {place.imageCredit} / {place.imageLicense}
                </a>
              )}
              {directUrl ? (
                <a
                  href={directUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <span>
                    {['hotel', 'resort', 'homestay'].includes(place.category)
                      ? 'Open Official Property / Booking Site'
                      : place.menuItems
                        ? 'View published menu'
                        : place.officialUrl
                          ? 'Official site'
                          : 'Visit listed website'}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  No confirmed operator link
                </span>
              )}

              <SavePlace place={place} />
              <a
                href={osmDir}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-blue-700" />
                <span>OSM Route</span>
              </a>
              <LocationActions point={place} />
            </div>
          </div>
        </div>
      </section>

      {/* Best Time to Visit Engine + Weather + Map */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">When to visit</h2>
              <p className="text-xs text-slate-500">
                Uses Open-Meteo solar/weather forecasts and provider opening hours
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Planned visit date"
                value={travelDate}
                disabled={analyzingTime}
                onChange={(e) => {
                  setBestTime(null);
                  setTravelDate(e.target.value);
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-800"
              />
              <button
                type="button"
                onClick={handleAnalyzeBestTime}
                disabled={analyzingTime || !travelDate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {analyzingTime ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Analyze Best Time</span>
              </button>
            </div>
          </div>

          {!weather && <p className="mt-4 text-sm text-slate-500">Weather unavailable for this location.</p>}
          {weather && (
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
              <div>
                <div className="text-slate-500">Current</div>
                <div className="font-mono font-bold text-slate-900 tabular-nums">
                  {weather.currentTempC}°C · {weather.condition}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Sunrise / Sunset</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {weather.daily[0]?.sunrise?.split('T')[1] || '—'} /{' '}
                  {weather.daily[0]?.sunset?.split('T')[1] || '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Precip / UV Max</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">
                  {weather.daily[0]?.precipitationProb == null
                    ? 'N/A'
                    : weather.daily[0].precipitationProb + '%'}{' '}
                  · UV {weather.daily[0]?.uvIndexMax ?? 'N/A'}
                </div>
              </div>
            </div>
          )}

          {bestTime ? (
            <div className="mt-4 space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold text-slate-900">
                  Recommended: {bestTime.recommendedSlot} ({bestTime.recommendedWindow})
                </span>
                <CloudSun className="h-4 w-4 text-blue-700" />
              </div>
              <p className="leading-relaxed text-slate-700">{bestTime.reasoning}</p>
              <p className="text-slate-600">
                <span className="font-semibold text-slate-800">Weather evidence:</span>{' '}
                {bestTime.weatherEvidence}
              </p>
              <p className="text-slate-600">
                <span className="font-semibold text-slate-800">Hours evidence:</span> {bestTime.hoursEvidence}
              </p>
              <p className="text-slate-500">
                <span className="font-semibold text-slate-700">Limitations:</span> {bestTime.limitations}
              </p>
              <div className="pt-1 text-[11px] text-slate-500">Sources: {bestTime.sources.join(' · ')}</div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500">
              Select your target date and click Analyze Best Time to see whether morning, afternoon, or
              evening fits the available opening hours and forecast. Suggestions are estimates.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">
            Exact Map Location &amp; Nearby
          </h2>
          {!nearMap ? (
            <button className="link" onClick={() => setNearMap(true)}>
              Show nearby map
            </button>
          ) : (
            <InteractiveMap
              center={[place.latitude, place.longitude]}
              zoom={15}
              heightClass="h-[280px]"
              selectedId={place.id}
              markers={[
                {
                  id: place.id,
                  name: place.name,
                  category: place.category,
                  latitude: place.latitude,
                  longitude: place.longitude,
                  address: place.address,
                },
                ...nearby.map((n) => ({
                  id: n.id,
                  name: n.name,
                  category: n.category,
                  latitude: n.latitude,
                  longitude: n.longitude,
                  address: n.address,
                })),
              ]}
              onSelectMarker={(id) => navigate(`/place/${id}`)}
            />
          )}
        </section>
      </div>

      {/* Photo Attribution Gallery (if multiple verified photos) */}
      {gallery.length > 0 && (
        <section className="panel">
          <h2 className="mb-3 font-bold">More photographs</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {gallery.map((ph) => (
              <button key={ph.url} type="button" onClick={() => setSlide(ph.url)}>
                <img
                  loading="lazy"
                  className="w-full h-44 object-cover rounded-xl"
                  referrerPolicy="no-referrer"
                  src={ph.url}
                  alt={ph.caption || place.name}
                  onError={(e) => {
                    e.currentTarget.parentElement!.hidden = true;
                  }}
                />
                <small>
                  {ph.credit} {ph.license}
                </small>
              </button>
            ))}
          </div>
          {slide && (
            <PhotoDialog title={place.name} close={() => setSlide(null)}>
              <img
                className="w-full max-h-[70dvh] object-contain"
                src={slide}
                referrerPolicy="no-referrer"
                alt={place.name}
                onError={() => setSlide(null)}
              />
            </PhotoDialog>
          )}
        </section>
      )}

      {/* Community Reviews */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Traveler Reviews ({reviews.length})
          </h2>
          {reviews.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No VOYANTA traveler reviews yet. Be the first to share your experience.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {reviews.map((rev) => (
                <div key={rev.id} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-display text-sm font-bold text-slate-900">{rev.title}</div>
                    <div className="flex items-center gap-1 text-xs font-semibold text-amber-600 tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      <span>{rev.rating}/5</span>
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{rev.comment}</p>
                  <div className="mt-2 text-[11px] text-slate-500">
                    {rev.authorName} {rev.visitDate ? `· Visited ${rev.visitDate}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <h2 className="font-display text-base font-bold text-slate-900">Write a Review</h2>
          <form onSubmit={handleSubmitReview} className="mt-3 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Rating</label>
              <select
                value={revRating}
                onChange={(e) => setRevRating(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
              >
                <option value={5}>5 — Exceptional</option>
                <option value={4}>4 — Very Good</option>
                <option value={3}>3 — Good</option>
                <option value={2}>2 — Fair</option>
                <option value={1}>1 — Poor</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Review Title</label>
              <input
                type="text"
                required
                maxLength={150}
                value={revTitle}
                onChange={(e) => setRevTitle(e.target.value)}
                placeholder="Great morning light and smooth entry"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Your Experience</label>
              <textarea
                required
                rows={3}
                maxLength={3000}
                value={revComment}
                onChange={(e) => setRevComment(e.target.value)}
                placeholder="Share helpful details for other travelers..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Date visited (optional)
              <input
                type="date"
                max={new Date().toLocaleDateString('sv-SE')}
                value={visitDate}
                onChange={(e) => setVisitDate(e.target.value)}
                className="mt-1 block border rounded-lg p-2"
              />
            </label>
            <button
              type="submit"
              formNoValidate={!user}
              disabled={submittingReview}
              className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submittingReview ? 'Submitting...' : user ? 'Publish Review' : 'Sign in to Review'}
            </button>
          </form>
        </div>
      </section>

      {/* Nearby Places */}
      <NearbySections places={nearby} />
    </div>
  );
};
