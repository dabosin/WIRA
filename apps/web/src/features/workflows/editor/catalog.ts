import { Clock, Cube, GitBranch, GitMerge, Lightning, type Icon } from '@phosphor-icons/react';
import { manualTriggerDefinition } from '@wira/contracts';

export interface NodePresentation {
  label: string;
  description: string;
  icon: Icon;
}

const PRESENTATIONS: Record<string, NodePresentation> = {
  [manualTriggerDefinition.type]: {
    label: manualTriggerDefinition.displayName,
    description: 'Start the workflow by hand',
    icon: Lightning,
  },
  condition: {
    label: 'Condition',
    description: 'Branch on a true or false check',
    icon: GitBranch,
  },
  merge: { label: 'Merge', description: 'Join several branches into one path', icon: GitMerge },
  delay: { label: 'Delay', description: 'Pause before the next step', icon: Clock },
};

export const PALETTE_NODE_TYPES = ['condition', 'merge', 'delay'] as const;

export function getNodePresentation(type: string): NodePresentation {
  const known = Object.hasOwn(PRESENTATIONS, type) ? PRESENTATIONS[type] : undefined;
  return known ?? { label: type, description: 'Unknown node type', icon: Cube };
}
