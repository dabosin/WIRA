import { useQuery } from '@tanstack/react-query';
import { HealthResponse } from '@wira/contracts';
import { fetchJson } from './api';

export function ApiStatusBadge() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => fetchJson('/health', HealthResponse),
  });

  if (health.isPending) {
    return <span className="text-xs text-label-secondary">Checking API…</span>;
  }
  if (health.isError) {
    return (
      <span role="alert" title={health.error.message} className="text-xs font-medium text-danger">
        API unreachable
      </span>
    );
  }
  return <span className="text-xs font-medium text-success">API {health.data.status}</span>;
}
