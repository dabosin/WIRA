import {
  ArrowsLeftRight,
  Clock,
  Cube,
  GitBranch,
  GitMerge,
  Lightning,
  type Icon,
} from '@phosphor-icons/react';
import { nodeDefinitions } from '@wira/contracts';
import { latestDefinition } from './model/node-specs';

export interface NodePresentation {
  label: string;
  description: string;
  icon: Icon;
}

export type PaletteEntry = NodePresentation & { type: string };
export interface PaletteGroup {
  name: string;
  entries: PaletteEntry[];
}

// Icons and groups are presentation only. A type missing here still gets a palette entry
// (group "Other", generic icon), so a new definition needs no change in this file.
const ICONS: Record<string, Icon> = {
  'manual-trigger': Lightning,
  condition: GitBranch,
  merge: GitMerge,
  delay: Clock,
  transform: ArrowsLeftRight,
};
const GROUPS: Record<string, string> = {
  condition: 'Flow',
  merge: 'Flow',
  delay: 'Flow',
  transform: 'Data',
};
const GROUP_ORDER = ['Flow', 'Data', 'Other'];

function iconFor(type: string): Icon {
  return (Object.hasOwn(ICONS, type) ? ICONS[type] : undefined) ?? Cube;
}

export function getNodePresentation(type: string): NodePresentation {
  const definition = latestDefinition(type);
  if (!definition) return { label: type, description: 'Unknown node type', icon: Cube };
  return {
    label: definition.displayName,
    description: definition.description,
    icon: iconFor(type),
  };
}

/** The latest version of every definition the user can add, in palette groups. */
export function paletteEntries(): PaletteGroup[] {
  const types = [
    ...new Set(nodeDefinitions.filter((item) => item.kind !== 'trigger').map((item) => item.type)),
  ];
  const groups = new Map<string, PaletteEntry[]>(GROUP_ORDER.map((name) => [name, []]));
  for (const type of types) {
    const name = (Object.hasOwn(GROUPS, type) ? GROUPS[type] : undefined) ?? 'Other';
    groups.get(name)?.push({ type, ...getNodePresentation(type) });
  }
  return [...groups]
    .filter(([, entries]) => entries.length > 0)
    .map(([name, entries]) => ({ name, entries }));
}
