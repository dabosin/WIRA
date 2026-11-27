import type { JsonObject, WorkflowGraph, WorkflowNode } from '@wira/contracts';

const trigger: WorkflowNode = {
  id: 'trigger',
  type: 'manual-trigger',
  typeVersion: 1,
  parameters: {},
};

const name: WorkflowNode = {
  id: 'name',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/trigger/firstName', last: '/trigger/lastName' } },
};

const contact: WorkflowNode = {
  id: 'contact',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { email: '/trigger/email' } },
};

const merge: WorkflowNode = {
  id: 'merge',
  type: 'merge',
  typeVersion: 1,
  parameters: {},
};

const join: WorkflowNode = {
  id: 'join',
  type: 'transform',
  typeVersion: 1,
  parameters: { fields: { first: '/name/first', email: '/contact/email' } },
};

const edges = [
  { id: 'e1', source: 'trigger', target: 'name' },
  { id: 'e2', source: 'trigger', target: 'contact' },
  { id: 'e3', source: 'name', target: 'merge' },
  { id: 'e4', source: 'contact', target: 'merge' },
  { id: 'e5', source: 'merge', target: 'join' },
];

export const fanOutJoin: WorkflowGraph = {
  formatVersion: 1,
  nodes: [trigger, name, contact, merge, join],
  edges,
};

export const failingBranch: WorkflowGraph = {
  formatVersion: 1,
  nodes: [
    trigger,
    name,
    { ...contact, parameters: { fields: { email: '/trigger/phone' } } },
    merge,
    join,
  ],
  edges,
};

export const fanOutJoinPayload: JsonObject = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
};
