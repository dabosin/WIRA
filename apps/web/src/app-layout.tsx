import { Link, Outlet } from '@tanstack/react-router';
import { Toaster } from 'sonner';
import { ApiStatusBadge } from './api-status-badge';

export function AppLayout() {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-stroke bg-surface-raised px-6">
        <Link to="/workflows" className="text-sm font-bold tracking-wide">
          WIRA
        </Link>
        <ApiStatusBadge />
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </div>
      <Toaster position="bottom-right" />
    </div>
  );
}
