import { useState, useEffect, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  Globe2,
  Landmark,
  BedDouble,
  Utensils,
  Database,
  ChartColumn,
  Settings,
  PanelLeft,
  ChevronRight,
  ArrowUpRight,
  LogOut,
  RefreshCw,
  CopyCheck,
  Compass,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import './admin.css';

export const sections = {
  overview: ['Overview', LayoutDashboard, 'Workspace'],
  users: ['Users', Users, 'Workspace'],
  roles: ['Roles and Permissions', ShieldCheck, 'Workspace'],
  destinations: ['Destinations', Globe2, 'Travel catalogue'],
  attractions: ['Attractions', Landmark, 'Travel catalogue'],
  accommodation: ['Accommodation', BedDouble, 'Travel catalogue'],
  dining: ['Food and Dining', Utensils, 'Travel catalogue'],
  duplicates: ['Duplicate Monitor', CopyCheck, 'Travel catalogue'],
  sources: ['Data Sources', Database, 'Administration'],
  reports: ['Reports', ChartColumn, 'Administration'],
  settings: ['Settings', Settings, 'Administration'],
} as const;
export type Section = keyof typeof sections;
export function AdminFrame({
  tab,
  select,
  refresh,
  loading,
  children,
}: {
  tab: Section;
  select: (tab: Section) => void;
  refresh: () => void;
  loading: boolean;
  children: ReactNode;
}) {
  const { user, navigate, logout } = useAuth();
  const [compact, collapse] = useState(false);
  const [open, drawer] = useState(false);
  const [name, , group] = sections[tab];
  const keys = Object.keys(sections) as Section[];
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') drawer(false);
    }
    window.addEventListener('keydown', escape);
    const mobile = matchMedia('(max-width: 900px)');
    const resize = () => drawer(false);
    mobile.addEventListener('change', resize);
    return () => {
      window.removeEventListener('keydown', escape);
      mobile.removeEventListener('change', resize);
    };
  }, []);
  return (
    <div className={'ac-root' + (compact ? ' ac-small' : '') + (open ? ' ac-open' : '')}>
      {open && <button className="ac-shade" aria-label="Dismiss menu" onClick={() => drawer(false)} />}
      <aside className="ac-rail">
        <div className="ac-logo">
          <Compass size={29} />
          <strong>
            VOYANTA <b>AI</b>
          </strong>
          <button aria-label="Close menu" onClick={() => drawer(false)}>
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Administration">
          {keys.map((key, i) => {
            const [label, Icon, heading] = sections[key];
            return (
              <div key={key}>
                {(!i || heading !== sections[keys[i - 1]][2]) && <h3>{heading}</h3>}
                <button
                  aria-label={label}
                  title={label}
                  aria-current={tab === key ? 'page' : undefined}
                  onClick={() => {
                    select(key);
                    drawer(false);
                  }}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </button>
              </div>
            );
          })}
        </nav>
        <div className="ac-bottom">
          <button aria-label="View website" title="View website" onClick={() => navigate('/')}>
            <ArrowUpRight size={18} />
            <span>View website</span>
          </button>
          <button aria-label="Sign out" title="Sign out" onClick={() => void logout()}>
            <LogOut size={18} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <div className="ac-body" inert={open || undefined}>
        <header className="ac-top">
          <button
            aria-label="Toggle sidebar"
            onClick={() => (matchMedia('(max-width: 900px)').matches ? drawer(!open) : collapse(!compact))}
          >
            <PanelLeft size={19} />
          </button>
          <div className="ac-crumb">
            <span>Admin Console</span>
            <ChevronRight size={14} />
            <b>{name}</b>
          </div>
          <button title="Refresh records" aria-label="Refresh records" disabled={loading} onClick={refresh}>
            <RefreshCw className={loading ? 'animate-spin' : ''} size={17} />
          </button>
          <button
            className="ac-profile"
            aria-label="Administrator profile"
            onClick={() => select('settings')}
          >
            <i>{user?.displayName.slice(0, 1).toUpperCase()}</i>
            <span>
              {user?.displayName}
              <small>{user?.displayName === 'Administrator' ? 'My profile' : 'Administrator'}</small>
            </span>
          </button>
        </header>
        <main>
          <div className="admin-head">
            <p>{group}</p>
            <h1>{name}</h1>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
