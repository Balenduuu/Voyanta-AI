import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type { PlaceItem } from '../types/voyanta';
import { BedDouble, Utensils, Compass } from 'lucide-react';
import { illustrated, photoUrl } from '../lib/photography';
import widths from '../../card-widths.json';

type VisualProps = {
  imageUrl?: string | null;
  title: string;
  category: string;
  credit?: string | null;
  className?: string;
  showCredit?: boolean;
  position?: number;
  large?: boolean;
};

export function PlaceVisual(props: VisualProps) {
  return <Photo key={[props.imageUrl, props.title, props.category, props.position].join('|')} {...props} />;
}
function Photo({
  imageUrl,
  title,
  category,
  position,
  credit,
  showCredit,
  large,
  className = 'h-44 w-full',
}: VisualProps) {
  const primary = photoUrl(imageUrl);

  const [index, choose] = useState(primary ? -1 : 0);
  const [ready, loaded] = useState(false);
  const [full, useFull] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  const src = primary;
  const width = (widths as Record<string, number>)[src];
  const preview = width && !full && !large ? '/travel/cards/' + src.slice(8).replaceAll('/', '-') : null;
  function next() {
    loaded(false);
    if (preview) {
      useFull(true);
      return;
    }
    useFull(false);
    choose((n) => n + 1);
  }
  useEffect(() => {
    if (ready || index !== -1 || !ref.current) return;
    let timeout: number | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        timeout = window.setTimeout(() => {
          if (!ref.current?.naturalWidth) {
            useFull(false);
            choose(0);
          }
        }, 6500);
      }
    });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [ready, index, src]);
  if (index >= 0) {
    const Icon = ['restaurant', 'cafe', 'dish', 'food'].includes(category)
      ? Utensils
      : ['hotel', 'homestay', 'resort', 'hostel'].includes(category)
        ? BedDouble
        : Compass;
    return (
      <span
        className={'photo-frame no-photo ' + className}
        aria-busy="false"
        data-kind="unavailable"
        aria-label={title + ' - photo unavailable'}
      >
        <Icon aria-hidden size={32} />
        <span className="absolute bottom-1 text-[11px] font-semibold">Photo unavailable</span>
      </span>
    );
  }
  const label = showCredit && credit ? 'Photo · ' + credit : '';
  return (
    <span className={'photo-frame ' + className} aria-busy={!ready} data-kind="exact">
      <img
        key={src + String(full)}
        ref={ref}
        alt={title}
        loading={large ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        width={640}
        height={384}
        src={src}
        srcSet={preview ? encodeURI(preview) + ' 640w, ' + encodeURI(src) + ' ' + width + 'w' : undefined}
        sizes={preview ? '(max-width: 700px) 95vw, (max-width: 1100px) 48vw, 400px' : undefined}
        onError={next}
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth < 120) next();
          else loaded(true);
        }}
      />
      {label && (
        <small className="photo-label" title={label}>
          {label}
        </small>
      )}
    </span>
  );
}

export function VenuePhoto({
  place,
  position,
  className = 'listing-photo w-full',
}: {
  place: PlaceItem;
  position?: number;
  className?: string;
}) {
  const { navigate } = useAuth();
  const p = illustrated(place);
  return (
    <button
      type="button"
      className="block w-full"
      aria-label={'View ' + p.name}
      onClick={() => navigate('/place/' + p.id)}
    >
      <PlaceVisual
        title={p.name}
        category={p.category}
        imageUrl={p.imageUrl}
        position={position}
        className={className}
      />
    </button>
  );
}
