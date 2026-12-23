import { illustrated } from '../components/Journey';
import { LocationActions } from './LocationActions';
import { ArrowUpRight, Clock, ExternalLink, MapPin, Star } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { PlaceItem } from '../types/voyanta';
import { PlaceVisual } from './PlaceVisual';
import { SavePlace } from './SavePlace';

export function PlaceCard({
  place: original,
  compact = false,
  position,
}: {
  place: PlaceItem;
  compact?: boolean;
  position?: number;
}) {
  const { navigate } = useAuth();
  const p = illustrated(original);
  const stay = ['hotel', 'resort', 'homestay'].includes(p.category);
  const href = stay ? p.bookingUrl || p.website : p.website;
  const open = () => navigate('/place/' + p.id);
  const kind = p.stayType || (p.category === 'homestay' ? 'Guest stay' : p.category);
  return (
    <article
      className="venue group photo-card"
      onClick={(e) => {
        if (!(e.target as Element).closest('a,button,dialog,summary')) open();
      }}
    >
      <div className="relative">
        <button type="button" className="w-full block" aria-label={'View ' + p.name} onClick={open}>
          <PlaceVisual
            imageUrl={p.imageUrl}
            title={p.name}
            category={p.category}
            position={position}
            className={compact ? 'h-36 w-full' : 'listing-photo w-full'}
          />
        </button>
        <span className="absolute z-[3] left-3 top-3 rounded-full bg-slate-950/70 backdrop-blur-md px-3 py-1.5 text-xs font-semibold capitalize text-white pointer-events-none">
          {kind.charAt(0).toUpperCase() + kind.slice(1)}
        </span>
        <SavePlace place={p} compact />
      </div>
      <div className="flex flex-1 flex-col gap-2.5 p-5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500">
          <MapPin size={14} className="text-blue-700" />
          {[p.city, p.country].filter(Boolean).join(', ') || 'Map location'}
          {p.rating != null && (
            <span className="ml-auto inline-flex items-center gap-1">
              <Star size={14} className="text-amber-500 fill-current" />
              {p.rating.toFixed(1)} {p.reviewCount ? '(' + p.reviewCount + ')' : ''}
            </span>
          )}
        </div>
        <h3 className="text-lg font-bold leading-snug tracking-tight">
          <button className="text-left hover:text-blue-700" onClick={open}>
            {p.name}
          </button>
        </h3>
        {p.description && <p className="text-sm text-slate-600 line-clamp-2">{p.description}</p>}
        {p.facilities?.length > 0 && (
          <div className="flex gap-1 flex-wrap">
            {p.facilities.slice(0, 4).map((item) => (
              <span key={item.replaceAll('_', ' ')} className="bg-blue-50 text-blue-800 rounded-md px-2 py-1 text-xs">
                {item.replaceAll('_', ' ')}
              </span>
            ))}
          </div>
        )}
        {p.cuisine && <p className="text-sm font-medium text-blue-700">{p.cuisine.replaceAll('_', ' ').replaceAll(';', ', ')}</p>}
        {p.menuItems && <p className="text-sm text-slate-600">{p.menuItems.join(' / ')}</p>}
        {p.openingHours && (
          <div className="flex gap-1.5 text-xs text-slate-600">
            <Clock size={14} className="shrink-0" />
            <span className="line-clamp-2">{p.openingHours}</span>
          </div>
        )}
        {p.address && !p.description?.endsWith('· ' + p.address) && (
          <p className="line-clamp-2 text-xs text-slate-500">{p.address}</p>
        )}
        {p.phone && <p className="text-xs text-slate-500">{p.phone}</p>}
        <p className="mt-auto pt-2 text-xs text-slate-500">
          {p.distanceKm != null
            ? p.distanceKm + ' km straight-line'
            : p.latitude.toFixed(4) + ', ' + p.longitude.toFixed(4)}{' '}
          {p.primaryProvider === 'openstreetmap'
            ? ' · OpenStreetMap'
            : p.primaryProvider === 'google_places'
              ? ' · Google Maps'
              : ''}
          {p.primaryProvider === 'wikipedia' && p.sourceUrl && (
            <a className="underline" rel="noreferrer" target="_blank" href={p.sourceUrl}>
              {' '}
              · Article (CC BY-SA)
            </a>
          )}
          {p.imageCredit && p.imageUrl?.startsWith('https://') && (
            <small className="block mt-1 text-[11px]">
              <a href={p.photoSource} target="_blank" rel="noreferrer">
                {p.imageCredit} {p.imageLicense}
              </a>
            </small>
          )}
        </p>
        <LocationActions point={p} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs font-bold">
          <button type="button" className="inline-flex items-center gap-1 py-2 text-blue-700" onClick={open}>
            Details <ArrowUpRight size={15} />
          </button>
          {href && (
            <a
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-white hover:bg-blue-700"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {stay && p.bookingUrl
                ? 'Check availability'
                : p.menuItems
                  ? 'View menu'
                  : p.officialUrl
                    ? 'Official site'
                    : 'Website'}
              <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
