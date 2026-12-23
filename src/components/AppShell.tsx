import { LocationInput } from '../components/LocationInput';
import React, { useState } from 'react';
import {
  PanelLeft,
  Globe2,
  Tickets,
  BedDouble,
  Bell,
  Bookmark,
  Briefcase,
  Compass,
  HelpCircle,
  Home,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
  Utensils,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const { user, unreadNotifications, currentPath, navigate, setAuthModalOpen, logout } = useAuth();
  const [collapsed, collapse] = useState(() => localStorage.getItem('voyanta.rail') === 'compact');
  React.useEffect(() => {
    localStorage.setItem('voyanta.rail', collapsed ? 'compact' : 'wide');
  }, [collapsed]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const pathname = currentPath.split('?')[0] || '/';

  function discoveryPath(path: string) {
    const term = new URLSearchParams(currentPath.split('?')[1]).get('q');
    return term &&
      ['/explore', '/destinations', '/accommodation', '/food-dining', '/things-to-do'].includes(
        path.split('?')[0],
      )
      ? path + (path.includes('?') ? '&' : '?') + 'q=' + encodeURIComponent(term)
      : path;
  }

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      navigate('/explore');
      return;
    }
    navigate(`/explore?q=${encodeURIComponent(q)}`);
    setMobileMenuOpen(false);
  };

  const navGroups = [
    {
      heading: 'Discover',
      items: [
        { label: 'Home', path: '/', Icon: Home },
        { label: 'Explore', path: '/explore', Icon: Compass },
        { label: 'Destinations', path: '/destinations', Icon: MapPin },
        { label: 'Accommodation', path: '/accommodation', Icon: BedDouble },
        { label: 'Food & Dining', path: '/food-dining', Icon: Utensils },
        { label: 'Things to Do', path: '/things-to-do', Icon: Tickets },
      ],
    },
    {
      heading: 'My Workspace',
      items: [
        { label: 'AI Trip Planner', path: '/planner', Icon: Sparkles },
        { label: 'My Trips', path: '/trips', Icon: Briefcase },
        { label: 'Saved Places', path: '/saved', Icon: Bookmark },
        { label: 'AI Assistant', path: '/chatbot', Icon: MessageSquare },
      ],
    },
    {
      heading: 'Account',
      items: [
        {
          label: 'Notifications',
          path: '/notifications',
          Icon: Bell,
          badge: unreadNotifications,
        },
        { label: 'Profile', path: '/profile', Icon: User },
        { label: 'Settings', path: '/settings', Icon: Settings },
        { label: 'Help and Support', path: '/help', Icon: HelpCircle },
        ...(user?.roleName === 'admin' && user.canAdmin
          ? [{ label: 'Admin', path: '/admin', Icon: ShieldCheck }]
          : []),
      ],
    },
  ];

  const pageTitle =
    navGroups.flatMap((g) => g.items).find((item) => item.path === pathname)?.label ||
    (pathname.startsWith('/place/') ? 'Place guide' : 'Password recovery');
  React.useEffect(() => {
    document.title = pageTitle + ' | VOYANTA AI';
  }, [pageTitle]);
  React.useEffect(() => {
    setMobileMenuOpen(false);
    setSearchQuery(new URLSearchParams(currentPath.split('?')[1]).get('q') || '');
  }, [currentPath]);
  const renderNavContent = () => (
    <div className="voy-rail flex min-h-full flex-col justify-between px-4 py-5">
      <div>
        <button
          type="button"
          onClick={() => {
            navigate('/');
            setMobileMenuOpen(false);
          }}
          aria-label="VOYANTA AI home"
          className="mb-6 flex w-full items-center gap-2.5 px-2 text-left"
        >
          <svg aria-hidden="true" className="voy-mark" width="37" height="38" viewBox="0 0 40 40">
            <circle cx="29" cy="9" r="4.4" fill="#efc36d" />
            <path d="M2 8L18 36L38 4L19 23L13 15Z" fill="#40d1bd" />
            <path d="M2 8L19 23L18 36Z" fill="#fff" />
            <path d="M8 5L18 18L24 12L18 14Z" fill="#a1efdf" />
          </svg>
          <span className="voy-name">
            VOYANTA <b>AI</b>
          </span>
        </button>

        <nav className="space-y-5" aria-label="Main Navigation">
          {navGroups.map((group) => (
            <div key={group.heading}>
              <div className="mb-1.5 px-2.5 text-[10px] tracking-[.16em] uppercase font-bold text-slate-500">
                {group.heading}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active =
                    item.path === '/'
                      ? pathname === '/'
                      : pathname === item.path || pathname.startsWith(`${item.path}/`);
                  return (
                    <button
                      key={item.path}
                      title={item.label}
                      aria-label={item.label}
                      aria-current={active ? 'page' : undefined}
                      type="button"
                      onClick={() => {
                        navigate(discoveryPath(item.path));
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-50 text-blue-700 font-bold'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <item.Icon className="h-[18px] w-[18px] shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {'badge' in item && item.badge && item.badge > 0 ? (
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                            active ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="mt-6 border-t border-slate-200 pt-4">
        {user ? (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              void logout();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <LogOut aria-label="Logout" className="h-4 w-4" />
            <span>Logout</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setAuthModalOpen(true);
            }}
            aria-label="Sign in or register"
            className="w-full rounded-xl bg-blue-700 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
          >
            <User className="inline mr-2" size={16} />
            <span>Sign In / Register</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={'voyanta-shell flex min-h-screen ' + (collapsed ? 'rail-small' : '')}
      data-section={pathname.split('/')[1] || 'home'}
    >
      <a href="#voyanta-main" className="skip-content">
        Skip to content
      </a>
      <aside className="rail-wrap hidden w-[226px] shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{renderNavContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMobileMenuOpen(false);
          }}
          className="fixed inset-0 z-[950] flex lg:hidden"
        >
          <div className="mobile-nav overflow-auto w-[270px] border-r border-slate-200 bg-white shadow-xl">
            <div className="flex justify-end p-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                autoFocus
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavContent()}
          </div>
          <div className="flex-1 bg-slate-950/35" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Workspace Header */}
        <header className="voy-top sticky top-0 z-[500] border-b border-slate-200 bg-white/95 px-4 py-4 backdrop-blur-xs sm:px-8">
          <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4">
            <div className="hidden lg:flex items-center gap-4">
              <button
                type="button"
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => collapse(!collapsed)}
                className="rail-switch"
              >
                <PanelLeft size={19} />
              </button>
              <span className="text-sm font-bold">{pageTitle}</span>
            </div>
            <div className="flex items-center gap-3 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
              >
                <Menu className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="font-display text-base font-extrabold text-slate-900 whitespace-nowrap"
              >
                VOYANTA <span className="text-blue-700">AI</span>
              </button>
            </div>

            <form onSubmit={handleGlobalSearch} className="hidden flex-1 items-center gap-2 sm:flex max-w-md">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <LocationInput
                  type="text"
                  value={searchQuery}
                  onValue={setSearchQuery}
                  onSelectLocation={(name) => navigate('/explore?q=' + encodeURIComponent(name))}
                  aria-label="Global search"
                  placeholder="Search destinations and places"
                  className="w-full rounded-full border border-slate-100 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>
            </form>

            <div className="flex items-center gap-3 shrink-0">
              <button
                title="Your saved places"
                aria-label="Open saved places"
                className="top-save"
                onClick={() => navigate('/saved')}
              >
                <Bookmark size={18} />
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => navigate('/notifications')}
                  aria-label="Notifications"
                  className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-700 px-1 font-mono text-[10px] font-bold text-white">
                      {unreadNotifications}
                    </span>
                  )}
                </button>
              )}

              {user ? (
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 font-display text-xs font-bold text-white">
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="hidden sm:block">
                    <div className="max-w-[120px] truncate text-xs font-semibold text-slate-900">
                      {user.displayName}
                    </div>
                    <div className="text-[11px] capitalize text-slate-500">{user.roleName}</div>
                  </div>
                </button>
              ) : (
                <>
                  <button
                    className="text-sm font-bold"
                    onClick={() => {
                      window.dispatchEvent(new Event('login'));
                      setAuthModalOpen(true);
                    }}
                  >
                    Log in
                  </button>
                  <button
                    className="brandButton"
                    onClick={() => {
                      window.dispatchEvent(new Event('signup'));
                      setAuthModalOpen(true);
                    }}
                  >
                    Sign up
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Mobile Search Bar */}
          <form onSubmit={handleGlobalSearch} className="mt-2.5 flex items-center gap-2 sm:hidden">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <LocationInput
                type="text"
                value={searchQuery}
                onValue={setSearchQuery}
                onSelectLocation={(name) => navigate('/explore?q=' + encodeURIComponent(name))}
                aria-label="Global search"
                placeholder="Search destinations and places"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              Search
            </button>
          </form>
        </header>

        <main
          id="voyanta-main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8"
        >
          {children}
        </main>

        <footer className="border-t border-slate-200 bg-white px-6 py-4 text-xs text-slate-500">
          <div className="voy-footer">
            <div>
              <strong>
                VOYANTA <b>AI</b>
              </strong>
              <p>Travel planning, from the first idea to the journey home.</p>
            </div>
            {navGroups.slice(0, 2).map((g) => (
              <div key={g.heading}>
                <h3>{g.heading}</h3>
                {g.items.slice(g.heading.startsWith('My') ? 0 : 1, 4).map((i) => (
                  <button key={i.path} onClick={() => navigate(discoveryPath(i.path))}>
                    {i.label}
                  </button>
                ))}
              </div>
            ))}
            <div>
              <h3>Travel resources</h3>
              <button onClick={() => navigate(discoveryPath('/explore?view=map'))}>Interactive map</button>
              <button onClick={() => navigate('/help')}>Help &amp; credits</button>
              <button onClick={() => navigate('/settings')}>Preferences</button>
            </div>
          </div>
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-display font-semibold text-slate-800">VOYANTA AI</span> · Travel discovery
              powered by{' '}
              <a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap contributors</a>,
              Wikimedia Commons, Open-Meteo &amp; Google Gemini.
            </div>
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => navigate('/help')} className="hover:text-slate-900">
                Photo credits &amp; Help
              </button>
              <Globe2 size={16} />
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
