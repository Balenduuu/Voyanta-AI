import { PasswordInput, EditorialCredits } from '../components/Journey';
import guidePhotos from '../../guide_photos.json';
import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck, HelpCircle, Loader2, Lock, Save, Shield, User } from 'lucide-react';
import { LocationInput } from '../components/LocationInput.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import type { NotificationItem, UserPreferences } from '../types/voyanta.ts';

export const NotificationsPage: React.FC = () => {
  const { user, navigate, setAuthModalOpen, setUnreadNotifications } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [problem, setProblem] = useState('');
  const loadNotifications = async () => {
    setLoading(true);
    try {
      const resp = await authFetch('/api/notifications');
      if (resp.ok) {
        const data = (await resp.json()) as { notifications: NotificationItem[] };
        setItems(data.notifications);
        setUnreadNotifications(data.notifications.filter((n) => !n.isRead).length);
      } else throw Error();
    } catch {
      setProblem('Notifications unavailable. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) loadNotifications();
    else setLoading(false);
  }, [user]);

  const markRead = async (id: number) => {
    const response = await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' }).catch(() => null);
    if (!response?.ok) return setProblem('Could not mark notifications as read.');
    setProblem('');
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadNotifications((c) => Math.max(0, c - 1));
  };

  const markAllRead = async () => {
    const response = await authFetch('/api/notifications/read-all', { method: 'POST' }).catch(() => null);
    if (!response?.ok) return setProblem('Could not mark notifications as read.');
    setProblem('');
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadNotifications(0);
  };

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <Bell className="mx-auto h-10 w-10 text-blue-700" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-900">Sign in to view Notifications</h1>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {problem && <p role="alert">{problem}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-600">
            Trip updates, account alerts, and itinerary confirmations.
          </p>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <CheckCheck className="h-4 w-4 text-blue-700" />
          <span>Mark all read</span>
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-700" />
          Loading notifications...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          You have no notifications.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                n.isRead ? 'border-slate-200 bg-white' : 'border-blue-300 bg-blue-50/40'
              }`}
            >
              <div>
                <div className="font-display text-sm font-bold text-slate-900">{n.title}</div>
                <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                <div className="mt-1 font-mono text-[11px] text-slate-400">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {n.linkUrl && (
                  <button
                    type="button"
                    onClick={() => navigate(n.linkUrl!)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open
                  </button>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { user, refreshUser, setAuthModalOpen, navigate } = useAuth();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [homeCity, setHomeCity] = useState(user?.homeCity || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setHomeCity(user.homeCity || '');
      setBio(user.bio || '');
    }
  }, [user]);

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <User className="mx-auto h-10 w-10 text-blue-700" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-900">Traveler Profile</h1>
        <p className="mt-1 text-sm text-slate-600">
          Sign in to manage your traveler profile and trip history.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    try {
      const resp = await authFetch('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ displayName, homeCity, bio }),
      });
      if (resp.ok) {
        await refreshUser();
        setStatusMsg('Profile updated.');
      } else setStatusMsg('Could not save your profile. Check the fields and retry.');
    } catch {
      setStatusMsg('Connection failed. Try saving again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="profile-card rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-4">
        <div className="flex items-center gap-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-900 font-display text-xl font-bold text-white">
            {user.displayName.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">{user.displayName}</h1>
            <div className="text-xs text-slate-500">{user.email}</div>
            <div className="mt-1 text-xs font-semibold capitalize text-blue-700">
              {user.roleName} · {user.authProvider === 'google' ? 'Google Sign-In' : 'Email Account'}
            </div>
          </div>
        </div>
        <div className="mt-6 space-y-2 border-t border-slate-100 pt-4 text-xs">
          <button
            type="button"
            onClick={() => navigate('/trips')}
            className="block w-full rounded-xl bg-slate-50 px-3 py-2 text-left font-semibold text-slate-800 hover:bg-slate-100"
          >
            View My Trips →
          </button>
          <button
            type="button"
            onClick={() => navigate('/saved')}
            className="block w-full rounded-xl bg-slate-50 px-3 py-2 text-left font-semibold text-slate-800 hover:bg-slate-100"
          >
            View Saved Places →
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="block w-full rounded-xl bg-slate-50 px-3 py-2 text-left font-semibold text-slate-800 hover:bg-slate-100"
          >
            Travel Preferences &amp; Security →
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-8">
        <h2 className="font-display text-lg font-bold text-slate-900">Edit Profile</h2>
        {statusMsg && (
          <div
            role={statusMsg === 'Profile updated.' ? 'status' : 'alert'}
            className="mt-3 rounded-lg border bg-white px-3 py-2 text-xs"
          >
            {statusMsg}
          </div>
        )}
        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="AccountPages-displayname"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Display Name
            </label>
            <input
              id="AccountPages-displayname"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="AccountPages-homecity"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Home City
            </label>
            <LocationInput
              id="AccountPages-homecity"
              type="text"
              value={homeCity}
              onValue={setHomeCity}
              placeholder="Default departure city for AI Trip Planner"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="AccountPages-travelerbio"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Traveler Bio
            </label>
            <textarea
              id="AccountPages-travelerbio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell VOYANTA AI about your travel interests..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save Profile'}</span>
          </button>
        </form>
      </section>
    </div>
  );
};

export const SettingsPage: React.FC = () => {
  const { user, refreshUser, setAuthModalOpen } = useAuth();
  const [prefs, setPrefs] = useState<UserPreferences>(
    user?.preferences ?? {
      currency: 'INR',
      travelType: 'cultural',
      accommodationPreference: 'hotel',
      foodPreference: 'local',
      transportPreference: 'public_transit',
      accessibilityNeeds: 'none',
      interests: ['architecture', 'local_food'],
      emailNotifications: true,
      weatherAlerts: true,
    },
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (user?.preferences) setPrefs(user.preferences);
  }, [user]);

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <Shield className="mx-auto h-10 w-10 text-blue-700" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-900">Sign in to manage Settings</h1>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-4 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  const savePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const resp = await authFetch('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ preferences: prefs }),
    }).catch(() => null);
    if (resp?.ok) {
      await refreshUser();
      setMsg('Preferences saved and synchronized with AI Assistant & Planner.');
    } else {
      setErr('Failed to update preferences.');
    }
  };

  const updatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    const resp = await authFetch('/api/profile/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: currentPassword || undefined, newPassword }),
    }).catch(() => null);
    if (!resp) return setErr('Network unavailable. Please retry.');
    const data = (await resp.json()) as { error?: string };
    if (resp.ok) {
      setCurrentPassword('');
      setNewPassword('');
      await refreshUser();
      setMsg('Password security updated.');
    } else {
      setErr(data.error || 'Could not update password.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="font-display text-2xl font-bold text-slate-900">User Settings &amp; Security</h1>
        <p className="mt-1 text-sm text-slate-600">
          Configure default AI planner preferences, dietary requirements, and password security.
        </p>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{err}</div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={savePreferences}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7"
        >
          <h2 className="font-display text-lg font-bold text-slate-900">Travel Preferences</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="AccountPages-preferredcurrency"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Preferred Currency
              </label>
              <select
                id="AccountPages-preferredcurrency"
                value={prefs.currency}
                onChange={(e) => setPrefs({ ...prefs, currency: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="INR">INR (₹)</option>
                <option value="JPY">JPY</option>
                <option value="SGD">SGD</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="AccountPages-defaultaccommodation"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Default Accommodation
              </label>
              <select
                id="AccountPages-defaultaccommodation"
                value={prefs.accommodationPreference}
                onChange={(e) => setPrefs({ ...prefs, accommodationPreference: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="hotel">Hotels</option>
                <option value="resort">Resorts</option>
                <option value="homestay">Homestays</option>
                <option value="boutique">Boutique Stays</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="AccountPages-foodpreference"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Food Preference
              </label>
              <select
                id="AccountPages-foodpreference"
                value={prefs.foodPreference}
                onChange={(e) => setPrefs({ ...prefs, foodPreference: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="local">Local &amp; Regional</option>
                <option value="vegetarian">Vegetarian</option>
                <option value="vegan">Vegan</option>
                <option value="halal">Halal</option>
                <option value="fine_dining">Fine Dining</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="AccountPages-accessibilityneeds"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Accessibility Needs
              </label>
              <input
                id="AccountPages-accessibilityneeds"
                type="text"
                aria-label="Accessibility needs"
                maxLength={500}
                value={prefs.accessibilityNeeds}
                onChange={(e) => setPrefs({ ...prefs, accessibilityNeeds: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-2 text-xs text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.weatherAlerts}
                onChange={(e) => setPrefs({ ...prefs, weatherAlerts: e.target.checked })}
              />
              <span>Weather-aware itinerary advisories</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.emailNotifications}
                onChange={(e) => setPrefs({ ...prefs, emailNotifications: e.target.checked })}
              />
              <span>In-app notifications for saved trips</span>
            </label>
          </div>

          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Save Preferences
          </button>
        </form>

        <form
          onSubmit={updatePassword}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5"
        >
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-blue-700" />
            <h2 className="font-display text-lg font-bold text-slate-900">Password Security</h2>
          </div>
          <p className="text-xs text-slate-500">
            {user.hasPassword
              ? 'Update your account password. Other sessions will be signed out.'
              : 'Set a local email/password credential in addition to Google Sign-In.'}
          </p>
          {user.hasPassword && (
            <div>
              <label
                htmlFor="AccountPages-currentpassword"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Current Password
              </label>
              <PasswordInput
                id="AccountPages-currentpassword"
                type="password"
                required
                aria-label="Current password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          )}
          <div>
            <label
              htmlFor="AccountPages-newpassword"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              New Password
            </label>
            <PasswordInput
              id="AccountPages-newpassword"
              type="password"
              required
              minLength={user.roleName === 'admin' ? 15 : 8}
              maxLength={256}
              aria-label="New password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={user.roleName === 'admin' ? 'Minimum 15 characters' : 'Minimum 8 characters'}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
          >
            {user.hasPassword ? 'Update Password' : 'Set Password'}
          </button>
        </form>
      </div>
    </div>
  );
};

import kerala from '../../kerala.json';
import catalog from '../../catalog.json';
import extra from '../../extra.json';
export function HelpPage() {
  const unsplash = {
    'Mount Fuji': '1490806843957-31f4c9a91c65',
    Kyoto: '1493976040374-85c8e12f0c0e',
    Paris: '1502602898657-3e91760cbb34',
    Bali: '1537996194471-e657df975ab4',
    Porto: '1555881400-74d7acaacd8b',
    Jaipur: '1477587458883-47145ed94245',
    Zurich: '1515488764276-beab7607c1e6',
  };
  return (
    <div className="panel space-y-4">
      <h1 className="text-2xl font-bold">Travel help & photo credits</h1>
      <p>
        Search a city in Explore. Open a place to see its sources, directions and available contact
        information. The planner supports 1 to 365 days. Sign in to save a trip and download its itinerary.
      </p>
      <p>
        Map data from{' '}
        <a className="link" href="https://www.openstreetmap.org/copyright">
          OpenStreetMap contributors (ODbL)
        </a>
        . Forecasts from{' '}
        <a className="link" href="https://open-meteo.com/">
          Open-Meteo
        </a>
        . Dashed lines connect stops directly. Select Show driving route for an OSRM estimate between listed
        places. Prices, hours and availability can change. Confirm with the provider before booking.
      </p>
      <p>
        Gemini suggestions can be wrong. When enabled, trip inputs or chat messages and relevant preferences
        may be sent to Google. Keep sensitive information out of your requests. Without Gemini the planner
        creates a local template.
      </p>
      <h3>
        Destination photos &middot; <a href="https://unsplash.com/license">Unsplash licence</a>
      </h3>
      {Object.entries(unsplash).map(([name, id]) => (
        <a key={id} className="link mr-4" href={'https://images.unsplash.com/photo-' + id}>
          {name}
        </a>
      ))}
      <h3>Kerala photographs from Wikimedia Commons</h3>
      <p>
        Images are displayed with responsive cropping. Open a title for the original photograph and
        attribution.
      </p>
      {Object.entries(kerala.photos).map(([name, image]) => (
        <p key={name}>
          <a className="link" href={image.photoSource}>
            {name}
          </a>{' '}
          &middot; {image.credit} &middot;{' '}
          {image.licenseUrl ? (
            <a className="underline" href={image.licenseUrl}>
              {image.license}
            </a>
          ) : (
            image.license
          )}
        </p>
      ))}
      <EditorialCredits />
      <h3>Wikimedia Commons photographs</h3>
      {Object.values(guidePhotos).map((photo) => (
        <p key={photo.image_url}>
          <a className="link capitalize" href={photo.image_source_url}>
            {photo.image_url.split('/').pop()?.replace('-guide.jpg', '').replaceAll('-', ' ')}
          </a>{' '}
          &middot; {photo.image_credit}
        </p>
      ))}
      {[
        ...catalog,
        ...extra,
        {
          name: 'Pathanamthitta Town',
          credit: 'Benny Ajantha',
          license: 'CC BY-SA 4.0',
          photoSource: 'https://commons.wikimedia.org/wiki/File:Pathanamthitta_Town.jpg',
        },
        {
          name: 'Pathanamthitta town panorama',
          credit: 'Prasanth Prakash',
          license: 'CC BY-SA 4.0',
          photoSource: 'https://commons.wikimedia.org/wiki/File:Pathanamthitta_town_(cropped).jpg',
        },
        {
          name: 'Aranmula Temple',
          credit: 'Sudhirn',
          license: 'CC BY 3.0',
          photoSource: 'https://commons.wikimedia.org/wiki/File:Aranmula_Temple.JPG',
        },
        {
          name: 'Hotel Okura Kyoto lobby',
          credit: '\u6c5f\u6238\u6751\u306e\u3068\u304f\u305e\u3046',
          license: 'CC BY-SA 4.0',
          photoSource: 'https://commons.wikimedia.org/wiki/File:Kyoto_Hotel_Okura-2.jpg',
        },
        {
          name: 'Inoda Coffee Main Shop',
          credit: 'mariemon',
          license: 'CC BY 3.0',
          photoSource: 'https://commons.wikimedia.org/wiki/File:Inoda6770.JPG',
        },
      ]
        .filter((x) => x.credit)
        .map((d) => (
          <p key={d.name}>
            <a className="link" href={d.photoSource}>
              {d.name}
            </a>{' '}
            &middot; {d.credit} &middot;{' '}
            <a
              href={
                'https://creativecommons.org/licenses/' +
                d.license?.slice(3).toLowerCase().replace(' ', '/') +
                '/'
              }
            >
              {d.license}
            </a>{' '}
            &middot; displayed with responsive cropping
          </p>
        ))}
    </div>
  );
}
