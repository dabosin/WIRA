import { CaretDown, CaretRight, X } from '@phosphor-icons/react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { RunSummary, StepView } from '@wira/contracts';
import { useState } from 'react';
import { Button } from '../../../../components/ui/button';
import { cn } from '../../../../lib/cn';
import { runListQuery, runQuery } from '../../repository/queries';
import { useWorkflowRepository } from '../../repository/repository-context';
import { getNodePresentation } from '../catalog';
import { nodeLabel } from '../model/node-specs';
import { useEditorStore } from '../store/editor-store-context';
import { durationMs, formatDuration, statusLabel, versionLabel } from './run-format';

export function RunsPanel({ workflowId }: { workflowId: string }) {
  const repository = useWorkflowRepository();
  const closeRuns = useEditorStore((state) => state.closeRuns);
  const list = useInfiniteQuery(runListQuery(repository, workflowId));
  const runs = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <aside
      aria-label="Runs"
      className="flex w-96 shrink-0 flex-col gap-3 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">Runs</h2>
        <Button variant="ghost" size="icon" aria-label="Close runs" onClick={closeRuns}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {list.isPending ? (
        <p className="text-sm text-label-secondary">Loading…</p>
      ) : list.isError ? (
        <p className="text-sm text-danger">Couldn't load the runs</p>
      ) : runs.length === 0 ? (
        <p className="text-sm text-label-secondary">No runs yet. Use Run to start one.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {runs.map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </ul>
      )}
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </aside>
  );
}

function statusColor(status: string): string {
  return status === 'failed'
    ? 'text-danger'
    : status === 'succeeded'
      ? 'text-success'
      : 'text-label-secondary';
}

function RunRow({ run }: { run: RunSummary }) {
  const [open, setOpen] = useState(false);
  const Caret = open ? CaretDown : CaretRight;
  const started = run.startedAt ?? run.createdAt;
  return (
    <li className="rounded-control border border-stroke">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-2 p-3 text-left text-xs"
        onClick={() => setOpen(!open)}
      >
        <Caret className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="font-semibold">{versionLabel(run)}</span>
        <span className={cn('font-semibold', statusColor(run.status))}>
          {statusLabel(run.status)}
        </span>
        <span className="ml-auto text-label-tertiary">
          {new Date(started).toLocaleString()} ·{' '}
          {formatDuration(durationMs(run.startedAt, run.finishedAt))}
        </span>
      </button>
      {open ? <RunDetails runId={run.id} /> : null}
    </li>
  );
}

function RunDetails({ runId }: { runId: string }) {
  const repository = useWorkflowRepository();
  const run = useQuery(runQuery(repository, runId));
  const nodes = useEditorStore((state) => state.document.graph.nodes);

  if (run.isPending) return <p className="px-3 pb-3 text-xs text-label-secondary">Loading…</p>;
  if (run.isError) return <p className="px-3 pb-3 text-xs text-danger">Couldn't load this run</p>;

  return (
    <div className="flex flex-col gap-2 border-t border-stroke p-3">
      {run.data.error ? <p className="text-xs text-danger">{run.data.error.message}</p> : null}
      {run.data.steps.length === 0 ? (
        <p className="text-xs text-label-secondary">No steps yet</p>
      ) : (
        run.data.steps.map((step) => {
          const node = nodes.find((item) => item.id === step.nodeId);
          const title = node ? nodeLabel(node) : getNodePresentation(step.nodeType).label;
          return <StepDetails key={step.id} step={step} title={title} />;
        })
      )}
    </div>
  );
}

function Json({ title, value }: { title: string; value: unknown }) {
  return (
    <details>
      <summary className="text-xs text-label-secondary">{title}</summary>
      <pre className="mt-1 overflow-x-auto rounded-control bg-surface-muted p-2 font-mono text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

function StepDetails({ step, title }: { step: StepView; title: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-control bg-surface-app p-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold">{title}</span>
        <span className={cn('font-semibold', statusColor(step.status))}>
          {statusLabel(step.status)}
        </span>
        {step.attempt > 1 ? (
          <span className="text-label-tertiary">attempt {step.attempt}</span>
        ) : null}
        <span className="ml-auto text-label-tertiary">
          {formatDuration(durationMs(step.startedAt, step.finishedAt))}
        </span>
      </div>
      {step.error ? <p className="text-xs text-danger">{step.error.message}</p> : null}
      {step.input ? <Json title="Input" value={step.input} /> : null}
      {step.output ? <Json title="Output" value={step.output} /> : null}
    </div>
  );
}
