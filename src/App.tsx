/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { PlaceLibrary } from './components/SavePlace';
import { AppShell } from './components/AppShell.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { FloatingChatbot } from './components/FloatingChatbot.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { HelpPage, NotificationsPage, ProfilePage, SettingsPage } from './pages/AccountPages.tsx';
import { AdminLogin } from './pages/AdminLogin';
import { AdminPage } from './pages/AdminPage.tsx';
import { CategoryDirectoryPage } from './pages/CategoryDirectoryPage.tsx';
import { ChatbotPage } from './pages/ChatbotPage.tsx';
import { ExplorePage } from './pages/ExplorePage.tsx';
import { HomePage } from './pages/HomePage';
import { Recovery } from './pages/Recovery';
import './discover.css';
import { PlaceDetailPage } from './pages/PlaceDetailPage.tsx';
import { PlannerPage } from './pages/PlannerPage.tsx';
import { SavedPage, TripsPage } from './pages/TripsAndSavedPages.tsx';

const RouterView: React.FC = () => {
  const { currentPath } = useAuth();
  const pathname = currentPath.split('?')[0] || '/';

  if (['/forgot', '/reset'].includes(pathname)) return <Recovery />;
  if (pathname === '/') return <HomePage />;
  if (pathname === '/explore') return <ExplorePage />;
  if (
    pathname === '/destinations' ||
    pathname === '/accommodation' ||
    pathname === '/food-dining' ||
    pathname === '/things-to-do'
  )
    return <CategoryDirectoryPage key={currentPath} mode={pathname} />;
  if (pathname === '/planner') return <PlannerPage />;
  if (pathname === '/trips') return <TripsPage />;
  if (pathname === '/saved') return <SavedPage />;
  if (pathname === '/chatbot') return <ChatbotPage />;
  if (pathname === '/notifications') return <NotificationsPage />;
  if (pathname === '/profile') return <ProfilePage />;
  if (pathname === '/settings') return <SettingsPage />;
  if (pathname === '/help') return <HelpPage />;


  if (pathname.startsWith('/place/')) {
    const id = Number(pathname.replace('/place/', '').split('/')[0]);
    if (Number.isInteger(id) && id > 0) {
      return <PlaceDetailPage key={id} placeId={id} />;
    }
  }

  return <HomePage />;
};

function Workspace() {
  const { user, loading, currentPath } = useAuth();
  const pathname = currentPath.split('?')[0];
  React.useEffect(() => {
    if (pathname === '/admin') document.title = 'Administration | VOYANTA AI';
  }, [pathname]);
  if (pathname === '/admin') {
    if (loading)
      return (
        <main role="status" className="grid min-h-screen place-items-center">
          Checking access...
        </main>
      );
    if (user?.roleName !== 'admin' || !user.canAdmin) return <AdminLogin />;
    return <AdminPage />;
  }
  return (
    <>
      <PlaceLibrary>
        <AppShell>
          <RouterView key={pathname} />
        </AppShell>
      </PlaceLibrary>
      <FloatingChatbot key={user?.id || 'guest'} />
      <AuthModal />
    </>
  );
}
export default function App() {
  return (
    <AuthProvider>
      <Workspace />
    </AuthProvider>
  );
}
