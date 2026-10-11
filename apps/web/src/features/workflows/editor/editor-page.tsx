import { useParams } from '@tanstack/react-router';

export function EditorPage() {
  const { workflowId } = useParams({ from: '/workflows/$workflowId' });
  return (
    <main className="px-6 py-8">
      <h1 className="text-2xl font-semibold">Workflow {workflowId}</h1>
    </main>
  );
}
