import { nodeDefinitions, type GraphIssue, type WorkflowNode } from '@wira/contracts';
import {
  fieldsOf,
  humanize,
  itemLabel,
  validateGraph,
  type FieldPath,
  type ParameterField,
} from '@wira/core';
import { findDefinition, nodeLabel } from './node-specs';
import type { EditorDocument } from './types';

export type IssueSeverity = 'error' | 'warning';
export interface EditorIssue extends GraphIssue {
  severity: IssueSeverity;
  text: string;
}

const WARNING_CODES = new Set(['unreachable', 'missing_parameter']);
const PARAMETER_CODES = new Set([
  'missing_parameter',
  'invalid_parameters',
  'invalid_pointer',
  'pointer_may_not_run',
]);

export function severityOf(code: string): IssueSeverity {
  return WARNING_CODES.has(code) ? 'warning' : 'error';
}

export function isParameterIssue(issue: GraphIssue): boolean {
  return PARAMETER_CODES.has(issue.code);
}

/** What a field shows under itself. The node and field names are already on screen. */
export function fieldMessage(issue: GraphIssue): string {
  if (issue.code === 'invalid_pointer') return 'Points at a node that is not upstream';
  if (issue.code === 'pointer_may_not_run') return 'Points at a step that may not have run';
  return issue.message;
}

interface Step {
  title: string;
  field?: ParameterField;
  /** The title replaces the one before it ("Rules" then "Rule 1" reads "Rule 1"). */
  replacesPrevious?: boolean;
}

function stepInto(field: ParameterField, key: string | number): Step {
  switch (field.kind) {
    case 'object': {
      const property = field.properties.find((item) => item.key === key);
      return property
        ? { title: property.field.title ?? humanize(property.key), field: property.field }
        : { title: String(key) };
    }
    case 'array':
      return {
        title: itemLabel(field.title, Number(key)),
        field: field.item,
        replacesPrevious: true,
      };
    case 'map':
      return { title: String(key), field: field.value };
    case 'union': {
      if (key === field.discriminator) {
        return { title: field.discriminatorTitle ?? humanize(field.discriminator) };
      }
      for (const variant of field.variants) {
        const property = variant.properties.find((item) => item.key === key);
        if (property) {
          return { title: property.field.title ?? humanize(property.key), field: property.field };
        }
      }
      return { title: String(key) };
    }
    default:
      return { title: String(key) };
  }
}

function fieldTrail(node: WorkflowNode | undefined, path: FieldPath): string[] {
  const definition = node && findDefinition(node.type, node.typeVersion);
  if (!definition) return path.map(String);
  const titles: string[] = [];
  let field: ParameterField | undefined = fieldsOf(definition);
  for (const key of path) {
    if (!field) {
      titles.push(String(key));
      continue;
    }
    const step = stepInto(field, key);
    if (step.replacesPrevious) titles.pop();
    titles.push(step.title);
    field = step.field;
  }
  return titles;
}

export function describeIssue(issue: GraphIssue, document: EditorDocument): string {
  const node = issue.nodeId
    ? document.graph.nodes.find((item) => item.id === issue.nodeId)
    : undefined;
  const label = node ? nodeLabel(node) : (issue.nodeId ?? '');
  const where = [label, ...fieldTrail(node, issue.path ?? [])].join(' › ');

  switch (issue.code) {
    case 'missing_parameter':
      return issue.message === 'Add at least one'
        ? `${where}: add at least one`
        : `${where} is required`;
    case 'invalid_parameters':
      return `${where}: ${issue.message}`;
    case 'invalid_pointer':
      return `${where} points at a node that is not upstream`;
    case 'pointer_may_not_run':
      return `${where} points at a step that may not have run`;
    case 'unreachable':
      return `${label} is not connected to the trigger`;
    case 'trigger_count':
      return 'The workflow needs exactly one trigger';
    case 'too_many_inputs':
      return `${label} accepts one incoming connection`;
    case 'trigger_incoming':
      return `${label} takes no incoming connection`;
    case 'delay_too_long':
      return 'Delays on one path add up to more than 7 days';
    case 'unknown_node':
      return node ? `Unknown node type ${node.type}@${node.typeVersion}` : issue.message;
    case 'invalid_handle': {
      const edge = document.graph.edges.find((item) => item.id === issue.edgeId);
      const source = edge && document.graph.nodes.find((item) => item.id === edge.source);
      return source
        ? `A connection leaves ${nodeLabel(source)} from an output it does not have`
        : issue.message;
    }
    default:
      return issue.message;
  }
}

function anchorNodeId(issue: GraphIssue, document: EditorDocument): string | undefined {
  if (issue.nodeId) return issue.nodeId;
  return document.graph.edges.find((item) => item.id === issue.edgeId)?.source;
}

/** Errors first, then warnings. Within each: graph-level issues, then top to bottom, left to right. */
export function editorIssues(document: EditorDocument): EditorIssue[] {
  const position = (issue: GraphIssue) => {
    const id = anchorNodeId(issue, document);
    return id ? document.positions[id] : undefined;
  };
  return validateGraph(document.graph, nodeDefinitions)
    .map((issue) => ({
      ...issue,
      severity: severityOf(issue.code),
      text: describeIssue(issue, document),
    }))
    .sort((left, right) => {
      if (left.severity !== right.severity) return left.severity === 'error' ? -1 : 1;
      const a = position(left);
      const b = position(right);
      if (!a || !b) return a ? 1 : b ? -1 : 0;
      return a.y - b.y || a.x - b.x;
    });
}

export interface IssueTarget {
  nodeId: string;
  /** Select the node and open its form (parameter issues only). */
  select: boolean;
  field?: FieldPath;
}

export function issueTarget(issue: GraphIssue, document: EditorDocument): IssueTarget | null {
  if (issue.nodeId) {
    return isParameterIssue(issue)
      ? { nodeId: issue.nodeId, select: true, field: issue.path ?? [] }
      : { nodeId: issue.nodeId, select: false };
  }
  const edge = issue.edgeId
    ? document.graph.edges.find((item) => item.id === issue.edgeId)
    : undefined;
  return edge ? { nodeId: edge.source, select: false } : null;
}
