import { AdminFrame, sections, type Section } from '../components/AdminFrame';
import { PhotoDialog } from '../components/LocationActions';
import { PlaceVisual } from '../components/PlaceVisual';
import { illustrated } from '../lib/photography';
import {
  Globe2,
  MapPin,
  CalendarDays,
  Bookmark,
  MessagesSquare,
  ArrowUpRight,
  History,
  ShieldCheck,
} from 'lucide-react';
import { Management } from '../components/Management';
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, GitMerge, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import type { PlaceItem, UserProfile } from '../types/voyanta.ts';

const categories = {
  accommodation: ['hotel', 'resort', 'homestay'],
  dining: ['restaurant', 'cafe', 'food'],
  attractions: ['attraction', 'viewpoint', 'experience'],
};
const icons: Record<string, typeof Users> = {
  users: Users,
  destinations: Globe2,
  places: MapPin,
  trips: CalendarDays,
  savedItems: Bookmark,
  reviews: MessagesSquare,
  providerSources: Database,
};
interface AdminOverviewData {
  stats: {
    users: number;
    destinations: number;
    places: number;
    trips: number;
    savedItems: number;
    reviews: number;
    providerSources: number;
  };
  sourceCounts: Array<{ provider: string; total: number }>;
  providers: Array<{ name: string; configured: boolean; tier: string; purpose: string }>;
  duplicateGroups: PlaceItem[][];
  auditLogs: Array<{
    id: number;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
  }>;
}

export const AdminPage: React.FC = () => {
  const { user, navigate, refreshUser, currentPath } = useAuth();
  const [query, searchUsers] = useState('');
  const [message, setMessage] = useState('');
  const requested = new URLSearchParams(currentPath.split('?')[1]).get('section') || 'overview';
  const tab: Section = Object.hasOwn(sections, requested) ? (requested as Section) : 'overview';
  const group = categories[tab as keyof typeof categories];
  const [adding, add] = useState(false);
  const [editing, edit] = useState<PlaceItem | null>(null);
  const [offset, page] = useState(0);
  const [total, count] = useState(0);
  const [visibility, filter] = useState('');
  const [searching, busy] = useState(false);
  const [revision, reload] = useState(0);
  function setTab(key: Section) {
    navigate(key === 'overview' ? '/admin' : '/admin?section=' + key);
  }
  useEffect(() => {
    setError('');
    setMessage('');
    add(false);
    edit(null);
    filterPlaces('');
    page(0);
    filter('');
    setPlaceList([]);
    window.scrollTo(0, 0);
  }, [tab]);
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [userList, setUserList] = useState<UserProfile[]>([]);
  const [placeList, setPlaceList] = useState<PlaceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // New curated place form
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('hotel');
  const [newCity, setNewCity] = useState('');
  const [newCountry, setNewCountry] = useState('');
  const [newLat, setNewLat] = useState('');
  const [newLon, setNewLon] = useState('');
  const [source, sourceChange] = useState(''),
    [placeFilter, filterPlaces] = useState('');
  const [newWebsite, setNewWebsite] = useState('');

  const [roles, setRoles] = useState<{ name: string }[]>([]);
  const [pending, setPending] = useState(false);
  async function commit(action: () => Promise<void>) {
    if (pending) return;
    setError('');
    setMessage('');
    setPending(true);
    try {
      await action();
    } catch {
      setError('Could not complete the operation. Check your connection and retry.');
    } finally {
      setPending(false);
    }
  }
  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, usrRes] = await Promise.all([
        authFetch('/api/admin/overview'),
        authFetch('/api/admin/users'),
      ]);
      if ([ovRes, usrRes].some((r) => r.status === 401 || r.status === 403)) {
        setOverview(null);
        setUserList([]);
        setPlaceList([]);
        await refreshUser();
        throw new Error('Administrator privileges are enforced on the server. Access denied.');
      }
      if (!ovRes.ok || !usrRes.ok) throw Error('Could not load admin records. Please retry.');
      const ov = (await ovRes.json()) as AdminOverviewData;
      const usr = (await usrRes.json()) as { users: UserProfile[]; roles: { name: string }[] };
      setRoles(usr.roles ?? []);

      setOverview(ov);
      setUserList(usr.users ?? []);
      reload((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load admin console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.roleName === 'admin') {
      loadAll();
    } else {
      setLoading(false);
    }
  }, [user?.id, user?.roleName]);

  useEffect(() => {
    if (!group || user?.roleName !== 'admin') return;
    busy(true);
    setError('');
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const r = await authFetch(
            '/api/admin/places?' +
              new URLSearchParams({
                q: placeFilter.trim(),
                section: tab,
                offset: String(offset),
                ...(visibility ? { verified: visibility } : {}),
              }),
            {
              signal: controller.signal,
            },
          );
          if (!r.ok) throw Error();
          const result = await r.json();
          if (!controller.signal.aborted) {
            if (offset && offset >= result.total) page(0);
            else {
              setPlaceList(result.places);
              count(result.total);
            }
          }
        } catch {
          if (!controller.signal.aborted) setError('Could not search the catalogue. Please retry.');
        } finally {
          if (!controller.signal.aborted) busy(false);
        }
      },
      placeFilter ? 250 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [tab, placeFilter, user?.id, offset, visibility, revision]);

  if (user?.roleName !== 'admin') return null;

  const matchingUsers = userList.filter((u) =>
    [u.email, u.displayName, u.roleName, String(u.id)].some((field) =>
      field?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const updateUser = async (id: number, patch: { roleName?: string; isActive?: boolean }) => {
    const target = userList.find((u) => u.id === id);
    if (
      !target ||
      !confirm(
        (patch.roleName
          ? 'Change role to ' + patch.roleName
          : patch.isActive
            ? 'Enable account'
            : 'Disable account') +
          ' for ' +
          target.email +
          '?',
      )
    )
      return;
    const resp = await authFetch(`/api/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (resp.ok) {
      const data = (await resp.json()) as { user: UserProfile };
      setMessage('Account updated. Existing local sessions were revoked.');
      setUserList((prev) => prev.map((u) => (u.id === id ? data.user : u)));
    } else {
      const err = (await resp.json()) as { error?: string };
      setError(err.error || 'User update rejected.');
    }
  };

  const createCuratedPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/admin/places', {
      method: 'POST',
      body: JSON.stringify({
        name: newName,
        category: newCategory,
        city: newCity,
        country: newCountry,
        latitude: Number(newLat),
        longitude: Number(newLon),
        sourceUrl: source,
        website: newWebsite || '',
      }),
    });
    if (resp.ok) {
      add(false);
      page(0);
      filterPlaces('');
      filter('');
      setNewName('');
      setNewCity('');
      setNewCountry('');
      setNewLat('');
      setNewLon('');
      setNewWebsite('');
      sourceChange('');
      await loadAll();
    } else {
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      setError(payload.error || 'Unable to create this listing. Check coordinates, source and duplicates.');
    }
  };

  const deletePlace = async (id: number) => {
    const resp = await authFetch(`/api/admin/places/${id}`, { method: 'DELETE' });
    if (resp.ok) await loadAll();
    else setError('Unable to delete this listing.');
  };

  const mergeDuplicates = async (keepId: number, mergeId: number) => {
    if (!confirm('Merge the records and keep the first listing?')) return;
    const resp = await authFetch('/api/admin/duplicates/merge', {
      method: 'POST',
      body: JSON.stringify({ keepId, mergeId }),
    });
    if (resp.ok) await loadAll();
    else setError('Could not merge these places.');
  };

  return (
    <AdminFrame tab={tab} select={setTab} loading={pending || loading} refresh={loadAll}>
      {message && (
        <p role="status" className="rounded-xl bg-teal-50 text-teal-900 p-3 text-sm">
          {message}
        </p>
      )}
      {pending && <p role="status">Updating records...</p>}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
          <button className="link ml-3" disabled={pending || loading} onClick={loadAll}>
            Refresh records
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-700" />
          Loading dashboard…
        </div>
      ) : (
        <>
          {(tab === 'roles' || tab === 'reports' || tab === 'destinations') && (
            <Management key={tab} section={tab} />
          )}
          {tab === 'settings' && (
            <section className="panel">
              <h2>Administrator profile</h2>
              <p className="my-3">
                {user.displayName} · {user.email}
              </p>
              <p className="mb-5 text-sm">
                Access is controlled by your assigned role and database permissions.
              </p>
              <div className="flex flex-wrap gap-3">
                <button className="ac-primary" onClick={() => navigate('/profile')}>
                  Edit profile
                </button>
                <button className="link" onClick={() => navigate('/settings')}>
                  Password and preferences
                </button>
              </div>
            </section>
          )}
          {tab === 'overview' && overview && (
            <>
              <div className="ac-stats">
                {Object.entries(overview.stats).map(([key, value]) => {
                  const Icon = icons[key] || Database;
                  return (
                    <div key={key}>
                      <Icon size={18} />
                      <strong>{value.toLocaleString()}</strong>
                      <small>{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</small>
                    </div>
                  );
                })}
              </div>
              <div className="ac-columns">
                <section className="panel">
                  <h2>
                    <History size={18} />
                    Recent activity
                  </h2>
                  {!overview.auditLogs.length && <p>No audit events recorded yet.</p>}
                  <div className="ac-events">
                    {overview.auditLogs.map((log) => (
                      <div key={log.id}>
                        <span>
                          <strong>{log.action.replaceAll('_', ' ').replaceAll('.', ' · ')}</strong>
                          <small>
                            {log.entityType} #{log.entityId}
                          </small>
                        </span>
                        <time>{new Date(log.createdAt).toLocaleString()}</time>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="panel">
                  <h2>
                    <ShieldCheck size={18} />
                    Manage catalogue
                  </h2>
                  {(
                    [
                      'destinations',
                      'attractions',
                      'accommodation',
                      'dining',
                      'duplicates',
                      'sources',
                    ] as Section[]
                  ).map((k) => {
                    const [label, Icon] = sections[k];
                    return (
                      <button className="ac-shortcut" key={k} onClick={() => setTab(k)}>
                        <Icon size={18} />
                        {label}
                        <ArrowUpRight size={16} />
                      </button>
                    );
                  })}
                </section>
              </div>
            </>
          )}
          {tab === 'sources' && overview && (
            <section className="panel">
              <p className="mb-4 text-sm">
                Catalogue records are stored in PostgreSQL. Provider names identify where records originated.
                External services can supply new results during public searches. Configuration does not
                guarantee availability.
              </p>
              <h2>Stored places by primary source</h2>
              <div className="my-5 grid gap-3 sm:grid-cols-2">
                {overview.sourceCounts?.map((row) => (
                  <div key={row.provider} className="rounded-lg border p-3">
                    <div className="flex justify-between">
                      <span>{row.provider}</span>
                      <strong>{row.total.toLocaleString()}</strong>
                    </div>
                    <progress
                      className="w-full accent-teal-700"
                      max={Math.max(1, overview.stats.places)}
                      value={row.total}
                    />
                  </div>
                ))}
              </div>
              <div className="mb-3 flex items-center gap-2">
                <Database className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  Provider Configuration Status
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Provider</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Tier</th>
                      <th className="py-2">Role in VOYANTA AI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.providers.map((p) => (
                      <tr key={p.name}>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">{p.name}</td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              p.configured ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {p.configured ? 'Configured' : 'Unavailable'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">{p.tier}</td>
                        <td className="py-2.5 text-slate-600">{p.purpose}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {tab === 'users' && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center gap-2">
                <Users className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-900">
                  User &amp; Role Management
                </h2>
              </div>
              <div className="flex flex-wrap gap-3 justify-between items-center mb-4">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => searchUsers(e.target.value)}
                  placeholder="Search accounts by name, email or role"
                  aria-label="Search accounts"
                  className="w-full max-w-md rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <span className="text-xs text-slate-600">
                  {matchingUsers.length} of {userList.length} accounts
                </span>
              </div>
              {!matchingUsers.length && (
                <p role="status" className="p-4 text-sm text-slate-600">
                  No matching accounts.
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="accounts w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">User</th>
                      <th className="py-2 pr-4">Email</th>
                      <th className="py-2 pr-4">Role</th>
                      <th className="py-2 pr-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {matchingUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">
                          {u.displayName} <span className="text-slate-500">#{u.id}</span>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-slate-600">{u.email}</td>
                        <td className="py-2.5 pr-4">
                          <select
                            aria-label={'Role for ' + u.email}
                            value={u.roleName}
                            disabled={pending || user.id === u.id}
                            onChange={(e) => commit(() => updateUser(u.id, { roleName: e.target.value }))}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                          >
                            {roles.map((r) => (
                              <option key={r.name} value={r.name}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 pr-4">
                          <button
                            type="button"
                            disabled={pending || user.id === u.id}
                            onClick={() => commit(() => updateUser(u.id, { isActive: !u.isActive }))}
                            className={`rounded-lg px-2.5 py-1 font-semibold ${
                              u.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {u.isActive ? 'Active' : 'Disabled'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {group && (
            <div className="space-y-6">
              {adding && (
                <PhotoDialog title="Add listing" close={() => add(false)}>
                  {error && <p role="alert">{error}</p>}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void commit(() => createCuratedPlace(e));
                    }}
                    className="rounded-2xl border border-slate-200 bg-white p-5"
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <Plus className="h-4 w-4 text-blue-700" />
                      <h2 className="font-display text-base font-bold text-slate-900">
                        Add a sourced listing for review
                      </h2>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <input
                        required
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Business or landmark name"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                      <select
                        aria-label="Listing category"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      >
                        {group.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        value={newCity}
                        onChange={(e) => setNewCity(e.target.value)}
                        placeholder="City"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                      <input
                        required
                        value={newCountry}
                        onChange={(e) => setNewCountry(e.target.value)}
                        placeholder="Country"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                      <input
                        required
                        type="number"
                        step="any"
                        value={newLat}
                        onChange={(e) => setNewLat(e.target.value)}
                        placeholder="Latitude"
                        className="rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                      />
                      <input
                        required
                        type="number"
                        step="any"
                        value={newLon}
                        onChange={(e) => setNewLon(e.target.value)}
                        placeholder="Longitude"
                        className="rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                      />
                      <input
                        type="url"
                        value={source}
                        required
                        onChange={(e) => sourceChange(e.target.value)}
                        placeholder="Source URL (required)"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                      <input
                        type="url"
                        value={newWebsite}
                        onChange={(e) => setNewWebsite(e.target.value)}
                        placeholder="Official website (optional)"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs sm:col-span-2"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Add Place
                      </button>
                    </div>
                  </form>
                </PhotoDialog>
              )}
              {editing && (
                <PhotoDialog title={'Edit ' + editing.name} close={() => edit(null)}>
                  <form
                    className="ac-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      void commit(async () => {
                        const r = await authFetch('/api/admin/places/' + editing.id, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            description: data.get('description'),
                            website: data.get('website'),
                          }),
                        });
                        if (!r.ok) {
                          setError('Unable to save. Check the website address and description.');
                          return;
                        }
                        edit(null);
                        await loadAll();
                      });
                    }}
                  >
                    <label>
                      Description
                      <textarea
                        rows={5}
                        name="description"
                        maxLength={1500}
                        defaultValue={editing.description || ''}
                      />
                    </label>
                    <label>
                      Official website
                      <input type="url" name="website" defaultValue={editing.website || ''} />
                    </label>
                    {error && <p role="alert">{error}</p>}
                    <button disabled={pending} className="ac-primary">
                      Save changes
                    </button>
                  </form>
                </PhotoDialog>
              )}
              <section className="panel">
                <div className="ac-controls">
                  <input
                    type="search"
                    aria-label="Filter listings"
                    placeholder="Filter name, city or type"
                    value={placeFilter}
                    onChange={(e) => {
                      page(0);
                      filterPlaces(e.target.value);
                    }}
                  />
                  <select
                    aria-label="Publication status"
                    value={visibility}
                    onChange={(e) => {
                      page(0);
                      filter(e.target.value);
                    }}
                  >
                    <option value="">All statuses</option>
                    <option value="true">Published</option>
                    <option value="false">Hidden</option>
                  </select>
                  <button
                    className="ac-primary"
                    onClick={() => {
                      setNewCategory(group[0]);
                      setError('');
                      add(true);
                    }}
                  >
                    <Plus size={16} />
                    Add listing
                  </button>
                </div>
                {searching ? (
                  <p role="status">Searching listings…</p>
                ) : (
                  <>
                    <div className="overflow-auto">
                      <table>
                        <thead>
                          <tr>
                            <th>Listing</th>
                            <th>Location</th>
                            <th>Origin</th>
                            <th>Status</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {placeList.map((row) => {
                            const p = illustrated(row);
                            return (
                              <tr key={p.id}>
                                <td>
                                  <a
                                    className="ac-entity"
                                    href={'/place/' + p.id}
                                    target="_blank"
                                    rel="noopener"
                                  >
                                    <PlaceVisual
                                      title={p.name}
                                      category={p.category}
                                      imageUrl={p.imageUrl}
                                      className="ac-photo"
                                    />
                                    <div>
                                      <strong>{p.name}</strong>
                                      <small>
                                        {p.category} · #{p.id}
                                      </small>
                                    </div>
                                  </a>
                                </td>
                                <td>
                                  {p.city}
                                  <small>{p.country}</small>
                                </td>
                                <td>
                                  {p.primaryProvider || 'Source unknown'}
                                  <small>Stored in PostgreSQL</small>
                                </td>
                                <td>
                                  <span className={p.isVerified ? 'ac-live' : 'ac-hidden'}>
                                    {p.isVerified ? 'Published' : 'Hidden'}
                                  </span>
                                </td>
                                <td>
                                  <div className="flex items-center gap-3">
                                    <button
                                      className="link"
                                      onClick={() => {
                                        edit(p);
                                        setError('');
                                      }}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      className="link"
                                      disabled={pending}
                                      onClick={() =>
                                        commit(async () => {
                                          const r = await authFetch('/api/admin/places/' + p.id, {
                                            method: 'PATCH',
                                            body: JSON.stringify({ isVerified: !p.isVerified }),
                                          });
                                          if (r.ok) await loadAll();
                                          else setError('Update failed');
                                        })
                                      }
                                    >
                                      {p.isVerified ? 'Hide' : 'Publish'}
                                    </button>
                                    <button
                                      aria-label={'Delete ' + p.name}
                                      className="text-red-700"
                                      onClick={() =>
                                        confirm('Delete ' + p.name + '?') && commit(() => deletePlace(p.id))
                                      }
                                    >
                                      <Trash2 size={16} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {!placeList.length && <p>No matching listings.</p>}
                    <div className="ac-controls mt-4">
                      <small>
                        {total ? offset + 1 : 0}–{offset + placeList.length} of {total}
                      </small>
                      <button disabled={!offset} onClick={() => page(offset - 80)}>
                        Previous
                      </button>
                      <button disabled={offset + 80 >= total} onClick={() => page(offset + 80)}>
                        Next
                      </button>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
          {tab === 'duplicates' && overview && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center gap-2">
                <GitMerge className="h-4 w-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-slate-900">Duplicate Data Monitor</h2>
              </div>
              {overview.duplicateGroups.length === 0 ? (
                <p className="text-xs text-slate-600">
                  Zero potential duplicate clusters detected across indexed places.
                </p>
              ) : (
                <div className="space-y-4">
                  {overview.duplicateGroups.map((group, idx) => (
                    <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                      <div className="font-semibold text-slate-900">
                        Cluster #{idx + 1}: {group[0].name} ({group[0].city})
                      </div>
                      <div className="mt-2 space-y-2">
                        {group.slice(1).map((dup) => (
                          <div key={dup.id} className="flex items-center justify-between">
                            <span>
                              #{dup.id} · {dup.name} ({dup.primaryProvider})
                            </span>
                            <button
                              type="button"
                              onClick={() => commit(() => mergeDuplicates(group[0].id, dup.id))}
                              className="rounded-lg bg-blue-700 px-3 py-1 font-semibold text-white"
                            >
                              Merge into #{group[0].id}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </AdminFrame>
  );
};
