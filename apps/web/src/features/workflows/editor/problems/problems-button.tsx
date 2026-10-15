import { CheckCircle, Warning, WarningCircle } from '@phosphor-icons/react';
import { useMemo, useRef } from 'react';
import { Button } from '../../../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../../../components/ui/popover';
import { cn } from '../../../../lib/cn';
import { issueTarget, type EditorIssue } from '../model/issues';
import { useEditorStore } from '../store/editor-store-context';

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function issueIdentity(issue: EditorIssue): string {
  return [issue.code, issue.nodeId ?? '', (issue.path ?? []).join('.'), issue.edgeId ?? ''].join(
    ':',
  );
}

export function ProblemsButton() {
  const issues = useEditorStore((state) => state.issues);
  const document = useEditorStore((state) => state.document);
  const open = useEditorStore((state) => state.ui.problemsOpen);
  const setOpen = useEditorStore((state) => state.setProblemsOpen);
  const focusNode = useEditorStore((state) => state.focusNode);
  // Set by a row click: that close moves focus to a form field, so the trigger must not take it back.
  const focusMovedRef = useRef(false);

  const { errors, warnings } = useMemo(
    () => ({
      errors: issues.filter((issue) => issue.severity === 'error').length,
      warnings: issues.filter((issue) => issue.severity === 'warning').length,
    }),
    [issues],
  );
  const label =
    issues.length === 0
      ? 'No problems'
      : `Problems: ${[
          errors > 0 ? plural(errors, 'error', 'errors') : null,
          warnings > 0 ? plural(warnings, 'warning', 'warnings') : null,
        ]
          .filter(Boolean)
          .join(', ')}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={label}>
          {issues.length === 0 ? (
            <CheckCircle className="size-4 text-success" weight="fill" aria-hidden="true" />
          ) : (
            <WarningCircle
              className={cn('size-4', errors > 0 ? 'text-danger' : 'text-warning')}
              weight="fill"
              aria-hidden="true"
            />
          )}
          {errors > 0 ? <span className="text-danger">{errors}</span> : null}
          {warnings > 0 ? <span className="text-warning">{warnings}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-96 p-0"
        onCloseAutoFocus={(event) => {
          if (!focusMovedRef.current) return;
          focusMovedRef.current = false;
          event.preventDefault();
        }}
      >
        <div className="border-b border-stroke px-3 py-2">
          <h2 className="text-sm font-semibold">Problems</h2>
        </div>
        {issues.length === 0 ? (
          <p className="px-3 py-4 text-sm text-label-secondary">No problems</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto py-1">
            {issues.map((issue, index) => {
              const identity = issueIdentity(issue);
              // Identical issues are told apart by how many came before them.
              const duplicates = issues
                .slice(0, index)
                .filter((other) => issueIdentity(other) === identity).length;
              const target = issueTarget(issue, document);
              const SeverityIcon = issue.severity === 'error' ? WarningCircle : Warning;
              const content = (
                <>
                  <SeverityIcon
                    className={cn(
                      'mt-0.5 size-4 shrink-0',
                      issue.severity === 'error' ? 'text-danger' : 'text-warning',
                    )}
                    weight="fill"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">
                      <span className="sr-only">
                        {issue.severity === 'error' ? 'Error: ' : 'Warning: '}
                      </span>
                      {issue.text}
                    </span>
                    {issue.severity === 'warning' ? (
                      <span className="block text-xs text-label-tertiary">Blocks publishing</span>
                    ) : null}
                  </span>
                </>
              );
              return (
                <li key={`${identity}#${duplicates}`}>
                  {target ? (
                    <button
                      type="button"
                      className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface-muted"
                      onClick={() => {
                        focusMovedRef.current = target.select;
                        focusNode(target.nodeId, {
                          select: target.select,
                          ...(target.field ? { field: target.field } : {}),
                        });
                      }}
                    >
                      {content}
                    </button>
                  ) : (
                    <div className="flex w-full items-start gap-2 px-3 py-2">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
