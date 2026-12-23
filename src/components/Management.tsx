import { useEffect, useState } from 'react';
import { PhotoDialog } from './LocationActions';
import { PlaceVisual } from './PlaceVisual';
import { authFetch } from '../lib/firebase';
type Row = {
  id: number;
  name: string;
  total: number;
  action: string;
  permissions: string[];
  title: string;
  comment: string;
  message: string;
  status: string;
  is_featured: boolean;
  country: string;
  image_url?: string;
  provider_source?: string;
  is_trending: boolean;
  season_tag?: string;
};
export function Management({ section }: { section: 'roles' | 'destinations' | 'reports' }) {
  const [editing, edit] = useState<Row | null>(null);
  const heading =
    section === 'roles'
      ? 'Role grants'
      : section === 'destinations'
        ? 'Destination directory'
        : 'Operations & reports';
  const [report, set] = useState<Record<string, Row[]>>({}),
    [area, choose] = useState(
      section === 'roles' ? 'Permissions' : section === 'destinations' ? 'Destinations' : 'Reviews',
    ),
    [error, fail] = useState(''),
    [q, search] = useState('');
  const [busy, busySet] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  async function load() {
    busySet(true);
    try {
      const r = await authFetch('/api/admin/reports');
      if (!r.ok) throw Error();
      set(await r.json());
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    } finally {
      busySet(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function run(area: string, id: number, message?: string) {
    const label =
      area === 'Send'
        ? 'Send notification to account'
        : area === 'Permissions'
          ? 'Change review access for role'
          : area === 'Destinations'
            ? 'Change featured status for destination'
            : 'Delete from ' + area;
    if (!confirm(label + ' #' + id + '?')) return;
    if (busy) return;
    busySet(true);
    try {
      const r = await authFetch('/api/admin/manage', {
        method: 'POST',
        body: JSON.stringify({ area, id, message }),
      });
      if (!r.ok) return fail('Operation failed. Check the record and try again.');
      fail('Updated');
      await load();
    } catch {
      fail('Network error. Please retry.');
    } finally {
      busySet(false);
    }
  }
  const rows = report[area]?.filter((r) => JSON.stringify(r).toLowerCase().includes(q.toLowerCase())) ?? [];
  if (unavailable) {
    return (
      <div className="panel" role="alert">
        <h3>{heading}</h3>
        <p className="my-3 text-slate-600">We couldn’t load the latest reports.</p>
        <button className="link" disabled={busy} onClick={() => void load()}>
          {busy ? 'Loading reports…' : 'Retry reports'}
        </button>
      </div>
    );
  }
  return (
    <div className="panel">
      <h3>{heading}</h3>
      {section === 'reports' && (
        <div className="report-tabs flex gap-2 flex-wrap my-4">
          {Object.keys(report)
            .filter((k) => !['Permissions', 'Destinations'].includes(k))
            .map((k) => (
              <button
                aria-pressed={area === k}
                className={area === k ? 'link' : ''}
                key={k}
                onClick={() => {
                  choose(k);
                  search('');
                  fail('');
                }}
              >
                {k === 'Traffic'
                  ? 'Planner & chat usage · 30 days'
                  : k === 'Popular'
                    ? 'Trips by destination'
                    : k}
              </button>
            ))}
        </div>
      )}
      {area === 'Notifications' && (
        <button
          className="brandButton"
          onClick={() => {
            const id = Number(prompt('Recipient account ID'));
            const message = id && prompt('Notification');
            if (message) run('Send', id, message);
          }}
        >
          Send notification
        </button>
      )}
      <input
        aria-label="Filter records"
        className="border rounded-lg p-2 my-3 w-full max-w-md"
        placeholder="Filter records"
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      <p role="status">{busy ? 'Loading records...' : error}</p>
      {editing && (
        <PhotoDialog title={'Edit ' + editing.name} close={() => edit(null)}>
          <form
            className="ac-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              busySet(true);
              fail('');
              try {
                const res = await authFetch('/api/admin/destinations/' + editing.id, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    isFeatured: data.has('featured'),
                    isTrending: data.has('trending'),
                    seasonTag: data.get('season'),
                  }),
                });
                if (!res.ok) throw Error();
                edit(null);
                await load();
              } catch {
                fail('Could not save the destination. Please retry.');
              } finally {
                busySet(false);
              }
            }}
          >
            <label>
              Best season
              <input name="season" defaultValue={editing.season_tag || ''} maxLength={100} />
            </label>
            <label>
              <input type="checkbox" name="featured" defaultChecked={editing.is_featured} /> Featured
            </label>
            <label>
              <input type="checkbox" name="trending" defaultChecked={editing.is_trending} /> Trending
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="ac-primary" disabled={busy}>
              Save changes
            </button>
          </form>
        </PhotoDialog>
      )}
      <div className="overflow-auto">
        {!busy && !rows.length && (
          <p className="rounded-lg bg-slate-50 p-4 text-slate-600">
            {q.trim() ? 'No matching records. Try a different filter.' : 'No records available.'}
          </p>
        )}
        {area === 'Destinations' ? (
          <table>
            <thead>
              <tr>
                <th>Destination</th>
                <th>Origin</th>
                <th>Visibility</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="ac-entity">
                      <PlaceVisual
                        title={r.name}
                        category="destination"
                        imageUrl={r.image_url}
                        className="ac-photo"
                      />
                      <div>
                        <strong>{r.name}</strong>
                        <small>{r.country}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    {r.provider_source || 'Source unknown'}
                    <small>Stored in PostgreSQL</small>
                  </td>
                  <td>
                    {r.is_featured ? 'Featured' : 'Standard'}
                    {r.is_trending ? ' · Trending' : ''}
                  </td>
                  <td>
                    <button className="link" onClick={() => edit(r)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          rows.map((r, i) =>
            typeof r.total === 'number' ? (
              <div key={i}>
                {r.name || r.action} · {r.total}
                <progress
                  className="block w-full"
                  max={Math.max(1, ...report[area].map((x) => x.total))}
                  value={r.total}
                />
              </div>
            ) : (
              <div className="border-t border-slate-200 py-3 flex items-center gap-3" key={r.id}>
                <span className="min-w-0 flex-1 wrap-anywhere">
                  #{r.id} {r.name || r.title} {r.status} {r.comment || r.message} {r.permissions?.join(', ')}
                </span>
                {r.name !== 'admin' && (
                  <button className="link" disabled={busy} onClick={() => run(area, r.id)}>
                    {area === 'Permissions'
                      ? 'Toggle reviews'
                      : area === 'Destinations'
                        ? r.is_featured
                          ? 'Unfeature'
                          : 'Feature'
                        : 'Delete'}
                  </button>
                )}
              </div>
            ),
          )
        )}
      </div>
    </div>
  );
}
