import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MapPin, Navigation, X } from 'lucide-react';
import { InteractiveMap } from './InteractiveMap';

type Point = {
  name: string;
  latitude: number;
  longitude: number;
  category?: string;
  address?: string | null;
};

export function PhotoDialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="photo-dialog"
      onCancel={close}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button type="button" aria-label="Close dialog" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function LocationActions({ point }: { point: Point }) {
  const [open, setOpen] = useState(false);
  const { latitude, longitude, name } = point;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return (
    <div className="location-actions">
      <button type="button" onClick={() => setOpen(true)}>
        <MapPin size={15} />
        View on Map
      </button>
      <a
        target="_blank"
        rel="noopener noreferrer"
        href={'https://www.google.com/maps/dir/?api=1&destination=' + latitude + ',' + longitude}
      >
        <Navigation size={15} />
        Get Directions
      </a>
      {open && (
        <PhotoDialog title={name} close={() => setOpen(false)}>
          <InteractiveMap
            center={[latitude, longitude]}
            zoom={point.category ? 16 : 12}
            markers={[
              {
                id: 'location',
                name,
                category: point.category || 'destination',
                latitude,
                longitude,
                address: point.address || '',
              },
            ]}
            heightClass="h-[min(55dvh,460px)]"
          />
          <p className="mt-3 text-sm text-slate-600">
            {point.address || name} · {latitude.toFixed(5)}, {longitude.toFixed(5)}
          </p>
        </PhotoDialog>
      )}
    </div>
  );
}
