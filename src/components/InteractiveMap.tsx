import { mapTiles } from '../lib/mapTiles';
import React, { useEffect, useRef } from 'react';
import { authFetch } from '../lib/firebase.ts';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarkerPoint {
  id: number | string;
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  address?: string | null;
  subtitle?: string;
}

interface InteractiveMapProps {
  center: [number, number];
  zoom?: number;
  markers: MapMarkerPoint[];
  routePoints?: Array<[number, number]>;
  selectedId?: number | string | null;
  onSelectMarker?: (id: number | string) => void;
  heightClass?: string;
}

function getMarkerColor(category: string): string {
  const c = category.toLowerCase();
  if (c === 'hotel' || c === 'resort' || c === 'homestay' || c === 'stays') return '#006e68';
  if (c === 'restaurant' || c === 'cafe' || c === 'food') return '#a6560b';
  if (c === 'viewpoint') return '#0284C7';
  if (c === 'attraction' || c === 'experience') return '#0F172A';
  return '#27506b';
}

function symbol(category: string) {
  const path = ['hotel', 'homestay', 'resort'].includes(category)
    ? 'M3 5V20M3 17H21V20M3 13H21V17M8 13V9H18Q21 9 21 13M5 10H6'
    : ['cafe', 'restaurant'].includes(category)
      ? 'M4 3V9Q8 14 12 9V3M8 3V21M19 21V3Q15 6 15 13H19'
      : category === 'experience'
        ? 'M2 19L10 5L15 13L18 9L23 19ZM7 10L10 12L13 10'
        : 'M3 9L12 3L21 9ZM6 12V18M12 12V18M18 12V18M3 21H21';
  return (
    '<svg width="16" height="16" viewBox="0 0 24 24" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="' +
    path +
    '"/></svg>'
  );
}
function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export const InteractiveMap: React.FC<InteractiveMapProps> = ({
  center,
  zoom = 13,
  markers,
  routePoints,
  selectedId,
  onSelectMarker,
  heightClass = 'h-[420px]',
}) => {
  type Route = { points: [number, number][]; distanceKm: number; minutes: number };
  const ids = routePoints
    ? markers
        .map((m) => m.id)
        .filter((id): id is number => typeof id === 'number')
        .filter((id, idx, arr) => idx === 0 || id !== arr[idx - 1])
    : [];
  const key = ids.join(',');
  const [drive, setDrive] = React.useState<{ key: string; route?: Route; error?: boolean }>();
  const current = drive?.key === key ? drive : undefined;
  const route = current?.route;
  const loadRoute = async () => {
    setDrive({ key });
    try {
      const r = await authFetch('/api/routes/driving', {
        method: 'POST',
        body: JSON.stringify({ placeIds: ids }),
      });
      if (!r.ok) throw Error();
      const data: Route = await r.json();
      setDrive((prev) => (prev?.key === key ? { key, route: data } : prev));
    } catch {
      setDrive((prev) => (prev?.key === key ? { key, error: true } : prev));
    }
  };
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      scrollWheelZoom: true,
    });

    mapTiles().addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.stop();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Update center when coordinates change cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (markers.length === 0) {
      map.setView(center, zoom);
    }
  }, [center[0], center[1], zoom, markers.length]);

  // Render markers and optional route polyline
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    map.stop();
    map.closePopup();
    group.clearLayers();

    const boundsCoords: Array<[number, number]> = [];

    let selected: L.Marker | undefined;
    for (const m of markers) {
      if (!Number.isFinite(m.latitude) || !Number.isFinite(m.longitude)) continue;
      boundsCoords.push([m.latitude, m.longitude]);
      const isSelected =
        selectedId !== undefined && selectedId !== null && String(selectedId) === String(m.id);
      const color = getMarkerColor(m.category);
      const size = isSelected ? 34 : 26;

      const icon = L.divIcon({
        className: '',
        html: `<div class="voyanta-marker-pin" style="width:${size}px;height:${size}px;background:${color};${
          isSelected ? 'outline:3px solid rgba(37,99,235,0.35);' : ''
        }">${symbol(m.category)}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([m.latitude, m.longitude], { icon, title: m.name, alt: m.name });

      const directionsUrl = `https://www.openstreetmap.org/directions?to=${m.latitude}%2C${m.longitude}`;
      const googleDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${m.latitude},${m.longitude}`;

      const popupEl = document.createElement('div');
      popupEl.className = 'min-w-[200px] space-y-1.5 text-slate-900';
      popupEl.innerHTML = `
        <div class="text-xs font-semibold text-blue-700 capitalize">${escapeHtml(m.category)}</div>
        <div class="text-sm font-bold leading-snug">${escapeHtml(m.name)}</div>
        ${m.address ? `<div class="text-xs text-slate-600">${escapeHtml(m.address)}</div>` : ''}
        <div class="flex items-center gap-3 pt-1 text-xs font-medium">
          ${
            typeof m.id === 'number'
              ? `<button data-voyanta-open="${m.id}" class="text-blue-700 hover:underline cursor-pointer">Open details</button>`
              : ''
          }
          <a href="${directionsUrl}" target="_blank" rel="noopener noreferrer" class="text-slate-700 hover:underline">OSM Route</a>
          <a href="${googleDirUrl}" target="_blank" rel="noopener noreferrer" class="text-slate-700 hover:underline">Maps Route</a>
        </div>
      `;

      popupEl.querySelector('[data-voyanta-open]')?.addEventListener('click', () => {
        onSelectMarker?.(m.id);
      });

      marker.bindPopup(popupEl);
      marker.on('add', () => marker.getElement()?.setAttribute('aria-label', m.name));
      marker.addTo(group);
      if (isSelected) selected = marker;
    }

    if (routePoints && routePoints.length >= 2) {
      L.polyline(route?.points ?? routePoints, {
        color: '#006e68',
        weight: 3.5,
        opacity: 0.78,
        dashArray: route ? undefined : '6 6',
      }).addTo(group);
    }

    const fit = () => {
      if (selected) {
        map.setView(selected.getLatLng(), 15, { animate: false });
        selected.openPopup();
      } else if (boundsCoords.length >= 2) {
        // OSRM snaps to roads, which can be far from a park or trail marker.
        const bounds = L.latLngBounds(boundsCoords);
        if (route) bounds.extend(L.latLngBounds(route.points));
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14, animate: false });
      } else if (boundsCoords.length === 1) {
        map.setView(boundsCoords[0], zoom, { animate: false });
      } else {
        map.setView(center, zoom);
      }
    };
    fit();
    const container = map.getContainer();
    let width = container.clientWidth;
    let height = container.clientHeight;
    const observer = new ResizeObserver(() => {
      if (width === container.clientWidth && height === container.clientHeight) return;
      width = container.clientWidth;
      height = container.clientHeight;
      map.invalidateSize({ pan: false });
      fit();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [markers, routePoints, selectedId, onSelectMarker, route]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${heightClass}`}
    >
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute right-3 top-3 z-[400] rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs">
        {route ? (
          <span>
            OSRM driving estimate {route.distanceKm} km / {route.minutes} min
            <br />
            OpenStreetMap
          </span>
        ) : (
          <>
            {new Set(ids).size >= 2 && (
              <button
                type="button"
                className="pointer-events-auto block text-blue-700 underline"
                disabled={!!current && !current.error}
                onClick={loadRoute}
              >
                {current?.error
                  ? 'Driving route unavailable. Retry'
                  : current
                    ? 'Routing...'
                    : 'Show driving route'}
              </button>
            )}
            OpenStreetMap · {routePoints && routePoints.length > 1 ? 'Straight connections - ' : ''}
            {markers.length} {markers.length === 1 ? 'location' : 'locations'}
          </>
        )}
      </div>
    </div>
  );
};
