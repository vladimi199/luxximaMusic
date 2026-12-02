import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type DragEvent } from 'react';
import { Icon } from '../icons';
import { cn } from '../format';
import {
  findGroup,
  findPanel,
  listGroups,
  dockFloat,
  floatPanel,
  focusFloat,
  moveFloat,
  resizeFloat,
  setSplitSizes,
  updateGroup,
  closePanel,
  movePanel,
  type DockZone,
  type DockNode,
  type GroupNode,
  type LayoutState,
  type PanelId,
  type PanelProps
} from '../layout';
import { PANELS, PanelContent } from '../panels';

const MIME = 'application/x-vkm-panel';

interface DragPayload {
  panel: PanelId;
  from: string;
}

interface DockProps extends PanelProps {
  onFocusPanel?: (panel: PanelId) => void;
}

export function Dock({ layout, setLayout }: DockProps): React.JSX.Element {
  useEffect(() => {
    const clamp = (): void => {
      setLayout((current) => {
        let changed = false;
        const floats = current.floats.map((float) => {
          const w = Math.min(float.w, Math.max(300, window.innerWidth - 16));
          const h = Math.min(float.h, Math.max(240, window.innerHeight - 140));
          const x = Math.max(0, Math.min(float.x, window.innerWidth - w - 8));
          const y = Math.max(32, Math.min(float.y, window.innerHeight - h - 100));
          if (x !== float.x || y !== float.y || w !== float.w || h !== float.h) changed = true;
          return { ...float, x, y, w, h };
        });
        return changed ? { ...current, floats } : current;
      });
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [setLayout]);

  return (
    <div className="dock-root">
      <DockTree node={layout.root} layout={layout} setLayout={setLayout} />
      {layout.floats.map((float) => (
        <FloatingWindow key={float.id} id={float.id} layout={layout} setLayout={setLayout} />
      ))}
    </div>
  );
}

function DockTree({
  node,
  layout,
  setLayout
}: {
  node: DockNode;
  layout: LayoutState;
  setLayout: PanelProps['setLayout'];
}): React.JSX.Element {
  if (node.type === 'group') {
    return <DockGroup group={node} layout={layout} setLayout={setLayout} />;
  }

  return (
    <div className={cn('dock-split', node.dir)}>
      {node.children.map((child, index) => (
        <div
          key={child.id}
          className="dock-cell"
          style={{
            flexGrow: node.sizes[index] ?? 1,
            flexBasis: 0,
            minWidth: node.dir === 'row' ? 150 : undefined,
            minHeight: node.dir === 'col' ? 110 : undefined
          }}
        >
          <DockTree node={child} layout={layout} setLayout={setLayout} />
          {index < node.children.length - 1 && (
            <SplitHandle
              dir={node.dir}
              sizes={node.sizes}
              index={index}
              splitId={node.id}
              setLayout={setLayout}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function SplitHandle({
  dir,
  sizes,
  index,
  splitId,
  setLayout
}: {
  dir: 'row' | 'col';
  sizes: number[];
  index: number;
  splitId: string;
  setLayout: PanelProps['setLayout'];
}): React.JSX.Element {
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const cell = event.currentTarget.parentElement;
    if (!cell) return;
    const container = cell.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const total = dir === 'row' ? rect.width : rect.height;
    if (total <= 0) return;
    const start = dir === 'row' ? event.clientX : event.clientY;
    const initial = [...sizes];
    event.currentTarget.setPointerCapture(event.pointerId);

    const onMove = (moveEvent: PointerEvent): void => {
      const current = dir === 'row' ? moveEvent.clientX : moveEvent.clientY;
      const delta = (current - start) / total;
      const next = [...initial];
      next[index] = Math.max(0.08, initial[index] + delta);
      next[index + 1] = Math.max(0.08, initial[index + 1] - delta);
      const sum = next.reduce((a, b) => a + b, 0);
      if (sum <= 0) return;
      setLayout((layout) => ({ ...layout, root: setSplitSizes(layout.root, splitId, next) }));
    };
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return <div className={cn('split-handle', dir)} onPointerDown={onPointerDown} role="separator" />;
}

function zoneFromEvent(element: HTMLElement, clientX: number, clientY: number): DockZone {
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return 'center';
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  const distances: Array<[DockZone, number]> = [
    ['left', x],
    ['right', 1 - x],
    ['top', y],
    ['bottom', 1 - y]
  ];
  const [zone, distance] = distances.reduce((min, item) => (item[1] < min[1] ? item : min));
  return distance < 0.22 ? zone : 'center';
}

function DockGroup({
  group,
  layout,
  setLayout
}: {
  group: GroupNode;
  layout: LayoutState;
  setLayout: PanelProps['setLayout'];
}): React.JSX.Element {
  const [zone, setZone] = useState<DockZone | null>(null);
  const active = group.tabs.includes(group.active) ? group.active : group.tabs[0];

  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer.types.includes(MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setZone(zoneFromEvent(event.currentTarget, event.clientX, event.clientY));
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setZone(null);
    const raw = event.dataTransfer.getData(MIME);
    if (!raw) return;
    let payload: DragPayload;
    try {
      payload = JSON.parse(raw) as DragPayload;
    } catch {
      return;
    }
    const source = findPanel(layout.root, payload.panel);
    if (source?.id === group.id && (group.tabs.length === 1 || zone === 'center')) {
      setLayout((current) => ({
        ...current,
        root: updateGroup(current.root, group.id, (g) => ({ ...g, active: payload.panel }))
      }));
      return;
    }
    const targetZone = zone ?? 'center';
    setLayout((current) => movePanel(current, payload.panel, group.id, targetZone));
  };

  const closeActive = (): void => {
    if (!active) return;
    setLayout((current) => closePanel(current, active));
  };

  return (
    <section
      className={cn('dock-group', zone && 'drop-active')}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setZone(null);
      }}
      onDrop={onDrop}
    >
      <div className="tab-bar">
        {group.tabs.map((tab) => (
          <div
            key={tab}
            className={cn('tab', tab === active && 'active')}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(MIME, JSON.stringify({ panel: tab, from: group.id } satisfies DragPayload));
              event.dataTransfer.effectAllowed = 'move';
            }}
            onClick={() =>
              setLayout((current) => ({
                ...current,
                root: updateGroup(current.root, group.id, (g) => ({ ...g, active: tab }))
              }))
            }
            title={PANELS[tab].hint}
          >
            {tab === 'mix' ? <Icon.sparkles size={13} /> : tab === 'library' ? <Icon.music size={13} /> : tab === 'playlists' ? <Icon.queue size={13} /> : tab === 'search' ? <Icon.search size={13} /> : tab === 'player' ? <Icon.disc size={13} /> : tab === 'cache' ? <Icon.download size={13} /> : <Icon.settings size={13} />}
            <span>{PANELS[tab].title}</span>
          </div>
        ))}
        <div className="tab-bar-spacer" />
        <div className="tab-bar-actions">
          <button
            type="button"
            className="icon-btn tiny"
            title="Открепить панель"
            onClick={() => active && setLayout((current) => floatPanel(current, active))}
          >
            <Icon.pin size={13} />
          </button>
          <button type="button" className="icon-btn tiny" title="Закрыть панель" onClick={closeActive}>
            <Icon.x size={13} />
          </button>
        </div>
      </div>
      <div className="group-body">
        {active ? (
          <PanelContent panel={active} layout={layout} setLayout={setLayout} />
        ) : (
          <div className="empty-state">Пустая группа</div>
        )}
      </div>
      {zone && (
        <div className={cn('drop-overlay', zone)}>
          <div className={cn('drop-preview', zone)}>
            {zone === 'center' ? 'Добавить вкладку' : 'Разделить панель'}
          </div>
        </div>
      )}
    </section>
  );
}

function FloatingWindow({
  id,
  layout,
  setLayout
}: {
  id: string;
  layout: LayoutState;
  setLayout: PanelProps['setLayout'];
}): React.JSX.Element | null {
  const item = layout.floats.find((float) => float.id === id);
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);

  const onHeaderPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    setLayout((current) => focusFloat(current, id));
    setDrag({ dx: event.clientX - (item?.x ?? 0), dy: event.clientY - (item?.y ?? 0) });
    const onMove = (moveEvent: PointerEvent): void => {
      setLayout((current) =>
        moveFloat(current, id, Math.max(0, moveEvent.clientX - (event.clientX - (item?.x ?? 0))), Math.max(32, moveEvent.clientY - (event.clientY - (item?.y ?? 0))))
      );
    };
    const onUp = (): void => {
      setDrag(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const onResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startW = item?.w ?? 440;
    const startH = item?.h ?? 520;
    const onMove = (moveEvent: PointerEvent): void => {
      setLayout((current) =>
        resizeFloat(
          current,
          id,
          Math.max(300, startW + moveEvent.clientX - startX),
          Math.max(240, startH + moveEvent.clientY - startY)
        )
      );
    };
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const dock = useCallback(() => {
    setLayout((current) => {
      const target = findGroup(current.root, findPanel(current.root, 'library')?.id ?? '') ?? listGroups(current.root)[0];
      return target ? dockFloat(current, id, target.id) : current;
    });
  }, [id, setLayout]);

  if (!item) return null;

  return (
    <div
      ref={frame}
      className={cn('float-window', drag && 'dragging')}
      style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.z }}
      onPointerDown={() => setLayout((current) => focusFloat(current, id))}
    >
      <div className="float-header" onPointerDown={onHeaderPointerDown}>
        <span className="float-title">{PANELS[item.panel].title}</span>
        <div className="float-actions">
          <button type="button" className="icon-btn tiny" title="Вернуть в док" onClick={dock}>
            <Icon.layout size={13} />
          </button>
          <button
            type="button"
            className="icon-btn tiny"
            title="Закрыть"
            onClick={() => setLayout((current) => closePanel(current, item.panel))}
          >
            <Icon.x size={13} />
          </button>
        </div>
      </div>
      <div className="float-body">
        <PanelContent panel={item.panel} layout={layout} setLayout={setLayout} />
      </div>
      <div className="float-resize" onPointerDown={onResizePointerDown} />
    </div>
  );
}
