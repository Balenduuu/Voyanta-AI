import React, { createContext, useContext, useEffect, useState } from 'react';
import { Bookmark, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';
import type { PlaceItem, SavedItem } from '../types/voyanta';

type Saved = Record<number, number>;
const Library = createContext<{
  items: Saved;
  update: React.Dispatch<React.SetStateAction<Saved>>;
  loading: boolean;
} | null>(null);

export function PlaceLibrary({ children }: { children: React.ReactNode }) {
  const { user, currentPath } = useAuth();
  const [items, update] = useState<Saved>({});
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    update({});
    setLoading(false);
    if (
      !user ||
      (currentPath !== '/' &&
        !/^\/(place\/|accommodation|things-to-do|hotels|stays|homestays|resorts|food|restaurants|experiences|attractions|maps|explore)/.test(
          currentPath,
        ))
    )
      return;
    setLoading(true);
    authFetch('/api/saved')
      .then(async (r) => {
        if (!r.ok) return;
        const data: { items: SavedItem[] } = await r.json();
        if (active)
          update(Object.fromEntries(data.items.filter((i) => i.placeId).map((i) => [i.placeId, i.id])));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, currentPath]);
  return <Library.Provider value={{ items, update, loading }}>{children}</Library.Provider>;
}

export function SavePlace({ place, compact = false }: { place: PlaceItem; compact?: boolean }) {
  const { user, loading: checkingSession, setAuthModalOpen } = useAuth();
  const { items, update, loading } = useContext(Library)!;
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = items[place.id];
  const toggle = async () => {
    if (!user) return setAuthModalOpen(true);
    setPending(true);
    setFailed(false);
    try {
      const r = await authFetch(
        '/api/saved' + (id ? '/' + id : ''),
        id
          ? { method: 'DELETE' }
          : {
              method: 'POST',
              body: JSON.stringify({ placeId: place.id, itemType: place.category, title: place.name }),
            },
      );
      if (!r.ok && !(id && r.status === 404)) throw Error();
      const next = id ? 0 : (await r.json()).item.id;
      update((old) => ({ ...old, [place.id]: next }));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };
  return (
    <div className={compact ? 'absolute z-[4] top-3 right-3 text-right' : ''}>
      <button
        type="button"
        aria-label={(id ? 'Unsave ' : 'Save ') + place.name}
        aria-pressed={!!id}
        onClick={toggle}
        disabled={checkingSession || loading || pending}
        className={
          'inline-flex items-center justify-center gap-2 rounded-full text-xs font-semibold shadow-sm ' +
          (compact ? 'size-10 ' : 'px-4 py-2.5 border border-slate-200 ') +
          (id ? 'bg-blue-700 text-white' : 'bg-white text-slate-800 hover:text-blue-700')
        }
      >
        {pending ? (
          <Loader2 size={16} className="animate-spin" />
        ) : (
          <Bookmark size={16} fill={id ? 'currentColor' : 'none'} />
        )}
        {!compact && (id ? 'Saved' : 'Save place')}
      </button>
      {failed && (
        <p role="alert" className="bg-white rounded-lg p-2 text-xs text-red-700">
          Could not update. Retry.
        </p>
      )}
    </div>
  );
}
