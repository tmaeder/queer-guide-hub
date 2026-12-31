import { useMemo, useState } from 'react';
import { Pencil } from '@/components/icons';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useInlineSave } from '@/hooks/useInlineSave';
import { useAdminFullEditRow } from '@/hooks/useAdminFullEditRow';
import { getContentType, getFieldGroupLabel } from '@/config/contentTypes';
import type { FieldConfig, FieldGroup } from '@/types/cms';
import { getEditorForFieldType } from './editors';
import { PipelineInspector } from '@/components/admin/audit/PipelineInspector';
import { StructuredValueView } from '@/components/cms/fields/structured/StructuredValueView';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contentType: string;
  contentId: string;
  contentName?: string;
  /** Seed data passed by the trigger (optional — fetched on open if absent). */
  currentData?: Record<string, unknown>;
  onSaved?: () => void;
}

/**
 * Auto-generated full-form editor. Renders every field in the registry
 * for the given content type, grouped by `field.group` (Accordion), and
 * routes each save through `useInlineSave` so semantics + audit logging
 * match the in-page Alt-click flow exactly. No batched save: each field
 * has its own ✓/✗ controls, identical to inline.
 */
export function AdminFullEditSheet({
  open,
  onOpenChange,
  contentType,
  contentId,
  contentName,
  currentData,
  onSaved,
}: Props) {
  const config = getContentType(contentType);
  const { data, setData, loading } = useAdminFullEditRow(
    config?.tableName,
    contentId,
    open && !!config,
    currentData,
    config?.editorApi?.load,
  );

  const fieldsByGroup = useMemo(() => {
    if (!config) return new Map<FieldGroup, FieldConfig[]>();
    const groups = new Map<FieldGroup, FieldConfig[]>();
    for (const f of config.fields) {
      if (f.hidden) continue;
      const list = groups.get(f.group) ?? [];
      list.push(f);
      groups.set(f.group, list);
    }
    return groups;
  }, [config]);

  if (!config) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Pencil size={16} />
            Edit {config.label.singular}
          </SheetTitle>
          <SheetDescription>{contentName ?? contentId} · changes save per-field</SheetDescription>
        </SheetHeader>

        {loading ? (
          <div className="mt-6 flex flex-col gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <Accordion
            type="multiple"
            defaultValue={[
              ...Array.from(fieldsByGroup.keys()),
              ...(config.extraPanels?.map((p) => `panel:${p.id}`) ?? []),
            ]}
            className="mt-4"
          >
            {Array.from(fieldsByGroup.entries()).map(([group, fields]) => (
              <AccordionItem key={group} value={group}>
                <AccordionTrigger>
                  <span className="flex items-center gap-2">
                    {getFieldGroupLabel(contentType, group)}
                    <Badge variant="outline">{fields.length}</Badge>
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="flex flex-col gap-4">
                    {fields.map((field) => (
                      <SheetField
                        key={field.name}
                        contentType={contentType}
                        recordId={contentId}
                        field={field}
                        value={data[field.name]}
                        onSaved={(next) => {
                          setData((prev) => ({ ...prev, [field.name]: next }));
                          onSaved?.();
                        }}
                      />
                    ))}
                  </div>
                </AccordionContent>
              </AccordionItem>
            ))}
            {(config.extraPanels ?? [])
              .filter((panel) => !panel.visibleWhen || panel.visibleWhen(data))
              .map((panel) => (
                <AccordionItem key={`panel:${panel.id}`} value={`panel:${panel.id}`}>
                  <AccordionTrigger>{panel.label}</AccordionTrigger>
                  <AccordionContent>{panel.render(contentId)}</AccordionContent>
                </AccordionItem>
              ))}

            {/* Pipeline & audit, for EVERY content type rather than as an
                `extraPanels` entry on each config. Declaring it per type would
                mean eleven near-identical blocks that drift apart the moment
                one is missed — and a type with no audit registry row would then
                render nothing, which reads as "this record has no history"
                instead of the loud error the RPC raises. Closed by default:
                the timeline is a ten-source union and most opens of this sheet
                are a one-field fix. */}
            <AccordionItem value="panel:pipeline-audit">
              <AccordionTrigger>Pipeline &amp; audit</AccordionTrigger>
              <AccordionContent>
                <PipelineInspector entityType={config.tableName} entityId={contentId} limit={120} />
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
      </SheetContent>
    </Sheet>
  );
}

interface SheetFieldProps {
  contentType: string;
  recordId: string;
  field: FieldConfig;
  value: unknown;
  onSaved: (next: unknown) => void;
}

function SheetField({ contentType, recordId, field, value, onSaved }: SheetFieldProps) {
  const Editor = getEditorForFieldType(field.type);
  const { save, saving } = useInlineSave(contentType, recordId);
  const [editing, setEditing] = useState(false);

  const readOnly = field.readOnly || !Editor;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {field.label}
          {field.required && <span className="text-destructive ml-0.5">*</span>}
        </span>
        {!editing && !readOnly && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setEditing(true)}
            aria-label={`Edit ${field.label}`}
          >
            <Pencil size={12} />
          </Button>
        )}
      </div>
      {editing && Editor ? (
        // eslint-disable-next-line react-hooks/static-components -- Editor resolved from inline-editor registry above; module-scope component, not redefined per render.
        <Editor
          field={field}
          initialValue={value}
          saving={saving}
          onCancel={() => setEditing(false)}
          onSave={async (next) => {
            const res = await save({ field, value: next });
            if (res.success) {
              setEditing(false);
              onSaved(next);
            }
          }}
        />
      ) : (
        <FieldDisplay field={field} value={value} />
      )}
      {field.helpText && <span className="text-xs text-muted-foreground">{field.helpText}</span>}
    </div>
  );
}

function FieldDisplay({ field, value }: { field: FieldConfig; value: unknown }) {
  if (value == null || value === '') {
    return <span className="text-sm text-muted-foreground italic">empty</span>;
  }
  if (field.type === 'boolean') {
    return <Badge variant={value ? 'default' : 'outline'}>{value ? 'On' : 'Off'}</Badge>;
  }
  if (field.type === 'image' && typeof value === 'string') {
    return (
      <img
        src={value}
        alt=""
        role="presentation"
        className="rounded-element border border-border max-w-32 max-h-32 object-contain"
      />
    );
  }
  if (field.type === 'images' && Array.isArray(value)) {
    return (
      <div className="flex flex-wrap gap-1">
        {(value as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .map((src, i) => (
            <img
              key={`${src}-${i}`}
              src={src}
              alt=""
              role="presentation"
              className="rounded-element border border-border h-auto w-auto max-h-12 max-w-12"
            />
          ))}
      </div>
    );
  }
  if (field.type === 'tags' && Array.isArray(value)) {
    return (
      <div className="flex flex-wrap gap-1">
        {(value as unknown[])
          .filter((x): x is string => typeof x === 'string')
          .map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
      </div>
    );
  }
  if (typeof value === 'object') {
    return <StructuredValueView value={value} />;
  }
  return <span className="text-sm break-all">{String(value)}</span>;
}
