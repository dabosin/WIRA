import { useQuery } from '@tanstack/react-query';
import { HealthResponse, Workspace } from '@wira/contracts';
import { fetchJson } from '../api';

export function HomePage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => fetchJson('/health', HealthResponse),
  });
  const workspace = useQuery({
    queryKey: ['workspaces', 'current'],
    queryFn: () => fetchJson('/workspaces/current', Workspace),
  });

  return (
    <main>
      <h1>WIRA</h1>
      <section>
        <h2>API</h2>
        {health.isPending ? (
          <p>Checking…</p>
        ) : health.isError ? (
          <p role="alert">API unreachable: {health.error.message}</p>
        ) : (
          <p>API status: {health.data.status}</p>
        )}
      </section>
      <section>
        <h2>Workspace</h2>
        {workspace.isPending ? (
          <p>Loading…</p>
        ) : workspace.isError ? (
          <p role="alert">Could not load the workspace: {workspace.error.message}</p>
        ) : (
          <p>{workspace.data.name}</p>
        )}
      </section>
    </main>
  );
}
