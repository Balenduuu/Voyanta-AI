import { useState, useEffect } from 'react';
import { authFetch } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import type { DestinationItem, SavedItem } from '../types/voyanta';
export function useBookmarks(fail: (reason: string) => void, enabled = true) {
  const { user, setAuthModalOpen } = useAuth();
  const [saved, setSaved] = useState<SavedItem[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setSaved([]);
    if (enabled && user)
      authFetch('/api/saved')
        .then(async (r) => {
          if (!r.ok) throw Error();
          const data = await r.json();
          if (active) setSaved(data.items);
        })
        .catch(() => {
          if (active) fail('Could not load saved places.');
        });
    return () => {
      active = false;
    };
  }, [user?.id, enabled]);
  async function save(d: DestinationItem, item?: SavedItem) {
    if (!user) return setAuthModalOpen(true);
    setBusy(true);
    try {
      const r = await authFetch(
        '/api/saved' + (item ? '/' + item.id : ''),
        item
          ? { method: 'DELETE' }
          : {
              method: 'POST',
              body: JSON.stringify({
                itemType: 'destination',
                destinationId: d.id,
                title: d.name,
                subtitle: d.country,
                imageUrl: d.imageUrl,
              }),
            },
      );
      if (!r.ok) throw Error();
      const result = await authFetch('/api/saved');
      if (!result.ok) throw Error();
      setSaved((await result.json()).items);
    } catch {
      fail('Could not update saved places.');
    } finally {
      setBusy(false);
    }
  }
  return { saved, busy, save };
}
