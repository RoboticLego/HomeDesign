import React from 'react';
import { UserCircle2 } from 'lucide-react';
import type { Me } from '../lib/api';

export type AppView =
  | 'overview' | 'wizard' | 'studio' | 'bridge'
  | 'login' | 'signup' | 'forgot' | 'reset' | 'account' | 'billing' | 'admin'
  | 'shops' | 'brief-new' | 'brief-edit' | 'brief'
  | 'board' | 'board-brief' | 'my-proposals' | 'proposal';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onExportBundle: () => void;
  me: Me | null;
  unread?: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onNavigate,
  onExportBundle,
  me,
  unread = 0,
}) => {
  // Signed-in people get their marketplace pages first; the wizard and
  // Visual4Story stay reachable from inside the studio.
  const roleItems: { id: AppView; label: string; also?: AppView[]; badge?: boolean }[] =
    me?.role === 'retailer'
      ? [{ id: 'shops', label: 'My shops', also: ['brief-new', 'brief-edit', 'brief', 'proposal'], badge: true }, { id: 'billing', label: 'Payments' }]
      : me?.role === 'designer'
        ? [
            { id: 'board', label: 'Brief board', also: ['board-brief'] },
            { id: 'my-proposals', label: 'My proposals', also: ['proposal'], badge: true },
            { id: 'billing', label: 'Plans' },
          ]
        : me?.role === 'admin'
          ? [{ id: 'admin', label: 'Review' }]
          : [];
  const navItems: { id: AppView; label: string; also?: AppView[]; badge?: boolean }[] = me
    ? [...roleItems, { id: 'studio', label: 'Studio', also: ['wizard', 'bridge'] }]
    : [
        { id: 'overview', label: 'Overview' },
        { id: 'wizard', label: 'Space Wizard' },
        { id: 'studio', label: 'Floorplan & BOM' },
        { id: 'bridge', label: 'Visual4Story' },
      ];

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          SpatialForge
        </button>

        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-7"
        >
          {navItems.map((item) => {
            const isActive = activeView === item.id || !!item.also?.includes(activeView);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? 'border-blue-600 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
{item.label}
                {item.badge && unread > 0 && (
                  <span className="ml-1.5 inline-grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-semibold align-middle" aria-label={`${unread} unread messages`}>
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 flex items-center gap-3">
          {me ? (
            <button
              type="button"
              onClick={() => onNavigate('account')}
              className={`inline-flex items-center gap-1.5 text-sm font-medium rounded-lg px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${activeView === 'account' ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'}`}
            >
              <UserCircle2 className="w-5 h-5" aria-hidden />
              <span className="hidden sm:inline max-w-32 truncate">{me.displayName}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="text-sm font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => onNavigate('signup')}
                className="px-3.5 py-2 text-xs font-medium text-slate-900 border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                Join
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onExportBundle}
            className="hidden sm:inline-flex px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            Export Config
          </button>
        </div>
      </div>

      {/* Mobile compact navigation row */}
      <nav
        aria-label="Mobile Navigation"
        className="flex md:hidden items-center justify-between gap-2 px-4 py-2 border-t border-slate-100 overflow-x-auto"
      >
        {navItems.map((item) => {
          const isActive = activeView === item.id || !!item.also?.includes(activeView);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
{item.label}
              {item.badge && unread > 0 && (
                <span className="ml-1.5 inline-grid place-items-center min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-semibold align-middle" aria-label={`${unread} unread messages`}>
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
