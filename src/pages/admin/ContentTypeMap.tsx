import { ContentBullet } from '@/components/cms/ContentBullet';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  type Node,
  type NodeProps,
  type Edge,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  navigableContentTypes,
  getContentTypeGroup,
  getContentTypeOrder,
  getContentTypeRelationships,
} from '@/config/contentTypeMap';
import { getRouteMinRole } from '@/config/adminNavigation';
import { roleAtLeast } from '@/config/adminRoles';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { Input } from '@/components/ui/input';
import { GRAPH_STROKE } from '@/components/admin/content-graph/contentGraphMeta';
import { cn } from '@/lib/utils';

type TypeNode = Node<
  {
    label: string;
    group: string;
    icon: (typeof navigableContentTypes)[number]['icon'];
    selected: boolean;
    dimmed: boolean;
  },
  'contentType'
>;

function ContentNode({ id, data }: NodeProps<TypeNode>) {
  return (
    <div
      className={cn(
        'w-60 rounded-container border bg-background px-4 py-4 text-foreground shadow-sm',
        data.selected ? 'border-foreground ring-2 ring-foreground' : 'border-border',
        data.dimmed && 'opacity-30',
      )}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center gap-2">
        <ContentBullet id={id} size={30} icon={data.icon} />
        <div>
          <p className="m-0 text-xs text-muted-foreground">{data.group}</p>
          <p className="m-0 text-sm font-bold">{data.label}</p>
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { contentType: ContentNode };

export default function ContentTypeMap() {
  const { effectiveRole = 'none' } = useAdminShell();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<TypeNode, Edge> | null>(null);
  const types = useMemo(
    () =>
      navigableContentTypes
        .filter((type) => roleAtLeast(effectiveRole, getRouteMinRole(`/admin/content/${type.id}`)))
        .sort((a, b) => getContentTypeOrder(a.id) - getContentTypeOrder(b.id)),
    [effectiveRole],
  );
  const relationships = useMemo(() => getContentTypeRelationships(types), [types]);
  const groups = [...new Set(types.map((type) => getContentTypeGroup(type.id)))];
  const matches = types.filter((type) =>
    `${type.label.plural} ${getContentTypeGroup(type.id)}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const focused = new Set(
    selected
      ? [
          selected,
          ...relationships
            .filter((edge) => edge.source === selected || edge.target === selected)
            .flatMap((edge) => [edge.source, edge.target]),
        ]
      : matches.map((type) => type.id),
  );
  const nodes: TypeNode[] = groups.flatMap((group, column) =>
    types
      .filter((type) => getContentTypeGroup(type.id) === group)
      .map((type, row) => ({
        id: type.id,
        type: 'contentType',
        position: { x: column * 300, y: row * 110 },
        draggable: false,
        ariaLabel: type.label.plural,
        data: {
          label: type.label.plural,
          icon: type.icon,
          group,
          selected: selected === type.id,
          dimmed: !focused.has(type.id),
        },
      })),
  );
  const edges: Edge[] = relationships.map((edge) => ({
    ...edge,
    type: 'smoothstep',
    label:
      selected && (edge.source === selected || edge.target === selected) ? edge.label : undefined,
    markerEnd: { type: MarkerType.ArrowClosed, color: GRAPH_STROKE },
    style: {
      stroke: GRAPH_STROKE,
      strokeWidth: 1.5,
      opacity: selected ? (edge.source === selected || edge.target === selected ? 1 : 0.06) : 0.18,
    },
  }));
  const focusKey = [...focused].sort().join(',');
  useEffect(() => {
    if (!flow) return;
    if (!selected && !search.trim()) {
      void flow.setViewport({ x: 24, y: 24, zoom: 1 });
      return;
    }
    const ids = selected
      ? [{ id: selected }]
      : focusKey
          .split(',')
          .filter(Boolean)
          .map((id) => ({ id }));
    if (!ids.length) return;
    void flow.fitView({ nodes: ids, minZoom: 0.85, maxZoom: 1.2, padding: 0.15, duration: 250 });
  }, [flow, focusKey, selected, search]);
  const current = types.find((type) => type.id === selected);
  const connections = relationships.filter(
    (edge) => edge.source === selected || edge.target === selected,
  );

  return (
    <div className="flex flex-col gap-4">
      <AdminArchetypeHeader title="Content map" />
      {effectiveRole === 'admin' && (
        <nav
          aria-label="Map view"
          className="flex w-fit max-w-full gap-2 overflow-auto rounded-element bg-surface-container p-1 text-sm font-medium"
        >
          <strong
            className="inline-flex min-h-11 shrink-0 items-center rounded-element bg-foreground px-4 font-medium text-background"
            aria-current="page"
          >
            Editor relationships
          </strong>
          <Link
            className="inline-flex min-h-11 shrink-0 items-center rounded-element px-4 no-underline hover:bg-muted"
            to="/admin/graph"
          >
            Record links
          </Link>
        </nav>
      )}
      <p className="m-0 text-13 text-muted-foreground">
        {types.length} content types · {relationships.length} editor relationships. Select type to
        trace its connections. Arrows point from an editor to its selectable reference types.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Input
          aria-label="Find content type"
          placeholder="Find content type…"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setSelected(null);
          }}
          className="h-11 max-w-sm bg-background"
        />
        <Link to="/admin/content" className="text-sm underline">
          All content records
        </Link>
        {selected && (
          <button type="button" className="text-sm underline" onClick={() => setSelected(null)}>
            Clear selection
          </button>
        )}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div
          className="h-[640px] min-w-0 overflow-hidden rounded-container border border-border bg-muted/20"
          role="region"
          aria-label="Content type relationships"
        >
          <ReactFlow
            onInit={setFlow}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodeClick={(_, node) => setSelected(node.id)}
            onPaneClick={() => setSelected(null)}
            nodesConnectable={false}
            deleteKeyCode={null}
            defaultViewport={{ x: 24, y: 24, zoom: 1 }}
            minZoom={0.15}
            maxZoom={1.8}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1} />
            <Controls showInteractive={false} orientation="horizontal" />
          </ReactFlow>
        </div>
        <aside
          className="rounded-container border border-border p-4"
          aria-label="Content type details"
        >
          {current ? (
            <>
              <h2 className="mt-0 text-15 font-bold">{current.label.plural}</h2>
              <p className="text-13 text-muted-foreground">
                {getContentTypeGroup(current.id)} ·{' '}
                {current.fields.filter((field) => !field.hidden && !field.virtual).length} editor
                fields
              </p>
              <Link to={`/admin/content/${current.id}`} className="text-sm font-semibold underline">
                Manage {current.label.plural}
              </Link>
              <h3 className="mt-6 text-13 font-bold">Editor relationships</h3>
              {connections.length ? (
                <ul className="space-y-2 pl-4 text-13">
                  {connections.map((edge) => {
                    const other = types.find(
                      (type) =>
                        type.id === (edge.source === current.id ? edge.target : edge.source),
                    )!;
                    return (
                      <li key={edge.id}>
                        <button
                          type="button"
                          className="text-left underline"
                          onClick={() => setSelected(other.id)}
                        >
                          {edge.source === current.id ? 'References' : 'Referenced by'}{' '}
                          {other.label.plural}
                        </button>
                        <span className="block text-2xs text-muted-foreground">{edge.label}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-13 text-muted-foreground">
                  No selectable references configured.
                </p>
              )}
            </>
          ) : (
            <>
              <h2 className="mt-0 text-15 font-bold">Explore content types</h2>
              <p className="text-13 text-muted-foreground">
                Pan or zoom map. Select type to highlight related types, or use directory below to
                open its records.
              </p>
              <p className="text-13 text-muted-foreground">
                Map follows current editor configuration and your access permissions.
              </p>
            </>
          )}
        </aside>
      </div>
      <section
        aria-label="Content type directory"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {groups.map((group) => (
          <div key={group}>
            <h2 className="text-13 font-bold">{group}</h2>
            <ul className="space-y-2 pl-4 text-13">
              {matches
                .filter((type) => getContentTypeGroup(type.id) === group)
                .map((type) => (
                  <li key={type.id}>
                    <Link
                      to={`/admin/content/${type.id}`}
                      className="inline-flex items-center gap-2 font-medium no-underline hover:underline"
                    >
                      <ContentBullet id={type.id} size={24} icon={type.icon} />
                      {type.label.plural}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {matches.length === 0 && (
          <p className="text-sm text-muted-foreground">No matching content types.</p>
        )}
      </section>
    </div>
  );
}
