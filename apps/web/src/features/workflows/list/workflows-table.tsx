import { Link } from '@tanstack/react-router';
import type { StoredWorkflow } from '../repository/stored-workflow';

const updatedFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function WorkflowsTable({ workflows }: { workflows: StoredWorkflow[] }) {
  return (
    <div className="overflow-hidden rounded-card border border-stroke bg-surface-raised">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stroke bg-surface-muted text-xs text-label-secondary uppercase">
          <tr>
            <th className="px-4 py-2.5 font-semibold">Name</th>
            <th className="w-28 px-4 py-2.5 font-semibold">Nodes</th>
            <th className="w-56 px-4 py-2.5 font-semibold">Last updated</th>
          </tr>
        </thead>
        <tbody>
          {workflows.map((workflow) => (
            <tr key={workflow.id} className="border-b border-stroke last:border-b-0">
              <td className="px-4 py-3">
                <Link
                  to="/workflows/$workflowId"
                  params={{ workflowId: workflow.id }}
                  className="font-semibold text-accent hover:underline"
                >
                  {workflow.name}
                </Link>
              </td>
              <td className="px-4 py-3 text-label-secondary">{workflow.graph.nodes.length}</td>
              <td className="px-4 py-3 text-label-secondary">
                {updatedFormat.format(new Date(workflow.updatedAt))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
