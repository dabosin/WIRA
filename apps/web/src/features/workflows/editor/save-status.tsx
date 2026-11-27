import { CheckCircle, CircleNotch, WarningCircle } from '@phosphor-icons/react';
import { Button } from '../../../components/ui/button';
import { useSaveStatus } from './store/draft-autosaver-context';

export function SaveStatusIndicator() {
  const status = useSaveStatus();

  if (status === 'conflict') {
    return (
      <span role="alert" className="flex items-center gap-2 text-xs text-danger">
        <WarningCircle className="size-4" aria-hidden="true" />
        Changed elsewhere
        <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span role="alert" className="flex items-center gap-1 text-xs text-danger">
        <WarningCircle className="size-4" aria-hidden="true" />
        Couldn't save
      </span>
    );
  }
  if (status === 'saving') {
    return (
      <span className="flex items-center gap-1 text-xs text-label-secondary">
        <CircleNotch className="size-4 animate-spin" aria-hidden="true" />
        Saving…
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-xs text-label-secondary">
      <CheckCircle className="size-4 text-success" aria-hidden="true" />
      Saved
    </span>
  );
}
