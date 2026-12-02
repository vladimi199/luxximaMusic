export type PanelId =
  | 'library'
  | 'playlists'
  | 'mix'
  | 'search'
  | 'player'
  | 'cache'
  | 'settings';

export type DockZone = 'left' | 'right' | 'top' | 'bottom' | 'center';

export interface GroupNode {
  type: 'group';
  id: string;
  tabs: PanelId[];
  active: PanelId;
}

export interface SplitNode {
  type: 'split';
  id: string;
  dir: 'row' | 'col';
  children: DockNode[];
  sizes: number[];
}

export type DockNode = GroupNode | SplitNode;

export interface FloatWindow {
  id: string;
  panel: PanelId;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

export interface LayoutState {
  root: DockNode;
  floats: FloatWindow[];
}

export interface PanelProps {
  layout: LayoutState;
  setLayout: (updater: (layout: LayoutState) => LayoutState) => void;
}

export const LAYOUT_KEY = 'vkm.layout';
export const WORKSPACES_KEY = 'vkm.workspaces';

export function uid(prefix = 'g'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}`;
}

export function group(tabs: PanelId[], active: PanelId = tabs[0], id = uid('g')): GroupNode {
  return { type: 'group', id, tabs, active };
}

const split = (dir: 'row' | 'col', children: DockNode[], sizes?: number[]): SplitNode => ({
  type: 'split',
  id: uid('s'),
  dir,
  children,
  sizes: normalizeSizes(sizes ?? children.map(() => 1 / children.length))
});

export function normalizeSizes(sizes: number[]): number[] {
  const positive = sizes.map((size) => (Number.isFinite(size) && size > 0 ? size : 0.01));
  const total = positive.reduce((sum, size) => sum + size, 0);
  return positive.map((size) => size / total);
}

export function defaultLayout(): LayoutState {
  return {
    root: split(
      'row',
      [
        group(['playlists'], 'playlists'),
        group(['library'], 'library'),
        split('col', [group(['search'], 'search'), group(['mix'], 'mix')], [0.36, 0.64])
      ],
      [0.23, 0.47, 0.3]
    ),
    floats: []
  };
}

export function findGroup(node: DockNode, id: string): GroupNode | null {
  if (node.type === 'group') return node.id === id ? node : null;
  for (const child of node.children) {
    const found = findGroup(child, id);
    if (found) return found;
  }
  return null;
}

export function findPanel(node: DockNode, panel: PanelId): GroupNode | null {
  if (node.type === 'group') return node.tabs.includes(panel) ? node : null;
  for (const child of node.children) {
    const found = findPanel(child, panel);
    if (found) return found;
  }
  return null;
}

export function listGroups(node: DockNode): GroupNode[] {
  if (node.type === 'group') return [node];
  return node.children.flatMap(listGroups);
}

export function updateGroup(
  node: DockNode,
  id: string,
  updater: (node: GroupNode) => GroupNode
): DockNode {
  if (node.type === 'group') return node.id === id ? updater(node) : node;
  const children = node.children.map((child) => updateGroup(child, id, updater));
  return { ...node, children };
}

export function replaceNode(node: DockNode, id: string, replacement: DockNode): DockNode {
  if (node.id === id) return replacement;
  if (node.type === 'group') return node;
  return { ...node, children: node.children.map((child) => replaceNode(child, id, replacement)) };
}

function removeEmpty(node: DockNode): DockNode | null {
  if (node.type === 'group') return node.tabs.length === 0 ? null : node;
  const children: DockNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, index) => {
    const kept = removeEmpty(child);
    if (kept) {
      children.push(kept);
      sizes.push(node.sizes[index] ?? 1);
    }
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0];
  return { ...node, children, sizes: normalizeSizes(sizes) };
}

export function removeGroup(root: DockNode, groupId: string): DockNode {
  const stripped = replaceNode(root, groupId, group([], 'library'));
  const next = removeEmpty(stripped);
  return next ?? group(['library'], 'library');
}

export function removePanel(
  root: DockNode,
  groupId: string,
  panel: PanelId
): DockNode {
  const next = updateGroup(root, groupId, (g) => {
    const tabs = g.tabs.filter((tab) => tab !== panel);
    return { ...g, tabs, active: tabs.includes(g.active) ? g.active : (tabs[0] ?? g.active) };
  });
  return removeEmpty(next) ?? group(['library'], 'library');
}

export function closePanel(layout: LayoutState, panel: PanelId): LayoutState {
  const owner = findPanel(layout.root, panel);
  if (owner) return { ...layout, root: removePanel(layout.root, owner.id, panel) };
  return { ...layout, floats: layout.floats.filter((f) => f.panel !== panel) };
}

export function addPanelToGroup(
  root: DockNode,
  groupId: string,
  panel: PanelId,
  index?: number
): DockNode {
  return updateGroup(root, groupId, (g) => {
    if (g.tabs.includes(panel)) return { ...g, active: panel };
    const tabs = [...g.tabs];
    tabs.splice(index ?? tabs.length, 0, panel);
    return { ...g, tabs, active: panel };
  });
}

export function splitWithPanel(
  root: DockNode,
  targetGroupId: string,
  panel: PanelId,
  zone: Exclude<DockZone, 'center'>
): DockNode {
  const target = findGroup(root, targetGroupId);
  if (!target) return root;
  const dir: 'row' | 'col' = zone === 'left' || zone === 'right' ? 'row' : 'col';
  const before = zone === 'left' || zone === 'top';
  const newGroup = group([panel], panel);
  const children = before ? [newGroup, target] : [target, newGroup];
  const parent = root.type === 'split' && root.dir === dir && root.children.some((c) => c.id === targetGroupId);
  if (parent && root.type === 'split') {
    const index = root.children.findIndex((c) => c.id === targetGroupId);
    const children2 = [...root.children];
    const sizes2 = [...root.sizes];
    const inserted = group([panel], panel);
    children2.splice(before ? index : index + 1, 0, inserted);
    sizes2.splice(before ? index : index + 1, 0, 0.3);
    return { ...root, children: children2, sizes: normalizeSizes(sizes2) };
  }
  return replaceNode(root, targetGroupId, { ...split(dir, children, [0.5, 0.5]), children });
}

export function movePanel(
  layout: LayoutState,
  panel: PanelId,
  targetGroupId: string,
  zone: DockZone
): LayoutState {
  const source = findPanel(layout.root, panel);
  let root = source ? removePanel(layout.root, source.id, panel) : layout.root;
  if (zone === 'center') {
    root = addPanelToGroup(root, targetGroupId, panel);
  } else {
    root = splitWithPanel(root, targetGroupId, panel, zone);
  }
  return { ...layout, root };
}

export function floatPanel(layout: LayoutState, panel: PanelId): LayoutState {
  if (layout.floats.some((f) => f.panel === panel)) return layout;
  const source = findPanel(layout.root, panel);
  const root = source ? removePanel(layout.root, source.id, panel) : layout.root;
  const index = layout.floats.length;
  const z = Math.max(20, ...layout.floats.map((f) => f.z)) + 1;
  return {
    root,
    floats: [
      ...layout.floats,
      {
        id: uid('f'),
        panel,
        x: 120 + index * 28,
        y: 96 + index * 28,
        w: 440,
        h: 520,
        z
      }
    ]
  };
}

export function dockFloat(layout: LayoutState, floatId: string, targetGroupId: string): LayoutState {
  const item = layout.floats.find((f) => f.id === floatId);
  if (!item) return layout;
  return {
    root: addPanelToGroup(layout.root, targetGroupId, item.panel),
    floats: layout.floats.filter((f) => f.id !== floatId)
  };
}

export function moveFloat(layout: LayoutState, floatId: string, x: number, y: number): LayoutState {
  return {
    ...layout,
    floats: layout.floats.map((f) => (f.id === floatId ? { ...f, x, y } : f))
  };
}

export function resizeFloat(
  layout: LayoutState,
  floatId: string,
  w: number,
  h: number
): LayoutState {
  return {
    ...layout,
    floats: layout.floats.map((f) => (f.id === floatId ? { ...f, w, h } : f))
  };
}

export function focusFloat(layout: LayoutState, floatId: string): LayoutState {
  const z = Math.max(20, ...layout.floats.map((f) => f.z)) + 1;
  return { ...layout, floats: layout.floats.map((f) => (f.id === floatId ? { ...f, z } : f)) };
}

export function resizeSplit(
  root: DockNode,
  splitId: string,
  index: number,
  delta: number
): DockNode {
  if (root.type === 'group') return root;
  if (root.id === splitId) {
    const sizes = [...root.sizes];
    const a = sizes[index] + delta;
    const b = sizes[index + 1] - delta;
    if (a < 0.08 || b < 0.08) return root;
    sizes[index] = a;
    sizes[index + 1] = b;
    return { ...root, sizes: normalizeSizes(sizes) };
  }
  return { ...root, children: root.children.map((child) => resizeSplit(child, splitId, index, delta)) };
}

export function setSplitSizes(root: DockNode, splitId: string, sizes: number[]): DockNode {
  if (root.type === 'group') return root;
  if (root.id === splitId) return { ...root, sizes: normalizeSizes(sizes) };
  return { ...root, children: root.children.map((child) => setSplitSizes(child, splitId, sizes)) };
}

export function loadLayout(): LayoutState {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return defaultLayout();
    const parsed = JSON.parse(raw) as LayoutState;
    if (!parsed?.root || (parsed.root.type !== 'split' && parsed.root.type !== 'group')) {
      return defaultLayout();
    }
    return { root: parsed.root, floats: Array.isArray(parsed.floats) ? parsed.floats : [] };
  } catch {
    return defaultLayout();
  }
}

export function saveLayout(layout: LayoutState): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    void fetch('/api/layouts/auto', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(layout)
    }).catch(() => undefined);
  } catch {
    // ignore quota errors
  }
}

export function listWorkspaces(): string[] {
  try {
    const raw = localStorage.getItem(WORKSPACES_KEY);
    const names = raw ? (JSON.parse(raw) as string[]) : [];
    return names.filter((name) => typeof name === 'string');
  } catch {
    return [];
  }
}

export function saveWorkspace(name: string, layout: LayoutState): string[] {
  const names = Array.from(new Set([...listWorkspaces(), name]));
  localStorage.setItem(WORKSPACES_KEY, JSON.stringify(names));
  localStorage.setItem(`${LAYOUT_KEY}.${name}`, JSON.stringify(layout));
  window.dispatchEvent(new Event('vkm-workspaces'));
  void fetch(`/api/layouts/${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(layout)
  }).catch(() => undefined);
  return names;
}

export function loadWorkspace(name: string): LayoutState | null {
  try {
    const raw = localStorage.getItem(`${LAYOUT_KEY}.${name}`);
    if (!raw) return null;
    return JSON.parse(raw) as LayoutState;
  } catch {
    return null;
  }
}

export function deleteWorkspace(name: string): string[] {
  const names = listWorkspaces().filter((item) => item !== name);
  localStorage.setItem(WORKSPACES_KEY, JSON.stringify(names));
  localStorage.removeItem(`${LAYOUT_KEY}.${name}`);
  window.dispatchEvent(new Event('vkm-workspaces'));
  void fetch(`/api/layouts/${encodeURIComponent(name)}`, { method: 'DELETE' }).catch(() => undefined);
  return names;
}
