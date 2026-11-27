export const NODE_TYPE_MIME = 'application/x-wira-node-type';

export function dragPreviewId(nodeType: string): string {
  return `node-drag-preview-${nodeType}`;
}
