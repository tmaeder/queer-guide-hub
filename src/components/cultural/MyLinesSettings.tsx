import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { TransitIcon } from '@/components/transit/TransitIcon';
import {
  useCulturalNodes,
  useMyCulturalPreferences,
  useSetCulturalPreferences,
} from '@/hooks/useCulturalGraph';
import { useToast } from '@/hooks/use-toast';

const MAX_LINES = 12;

export function MyLinesSettings() {
  const { data: nodes = [] } = useCulturalNodes();
  const { data: stored } = useMyCulturalPreferences();
  const savePreferences = useSetCulturalPreferences();
  const { toast } = useToast();
  const [draftLines, setDraftLines] = useState<string[] | null>(null);
  const [draftThemeEnabled, setDraftThemeEnabled] = useState<boolean | null>(null);
  const lines = draftLines ?? stored?.line_node_ids ?? [];
  const themeEnabled = draftThemeEnabled ?? stored?.theme_mode === 'my_lines';

  const toggle = (nodeId: string) => {
    setDraftLines(
      lines.includes(nodeId)
        ? lines.filter((id) => id !== nodeId)
        : lines.length < MAX_LINES
          ? [...lines, nodeId]
          : lines,
    );
  };

  const save = async () => {
    try {
      await savePreferences.mutateAsync({
        followed_node_ids: stored?.followed_node_ids ?? [],
        line_node_ids: lines,
        theme_mode: themeEnabled ? 'my_lines' : 'standard',
      });
      toast({
        title: 'My Lines saved',
        description: 'Your choices can shape routes and recommendations.',
      });
    } catch (error) {
      toast({
        title: 'Could not save My Lines',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  return (
    <section aria-labelledby="my-lines-heading" className="space-y-4">
      <div>
        <div className="flex items-center gap-2">
          <TransitIcon name="route" size={22} />
          <h3 id="my-lines-heading" className="text-title font-bold">
            My Lines
          </h3>
        </div>
        <p className="mt-1 text-13 leading-relaxed text-muted-foreground">
          Choose up to {MAX_LINES} flags, symbols or movements for your private discovery route.
          These choices personalize recommendations; they do not publish or infer your identity.
        </p>
      </div>

      <div className="grid max-h-72 gap-2 overflow-y-auto rounded-container bg-muted p-4 sm:grid-cols-2">
        {nodes.map((node) => {
          const selected = lines.includes(node.id);
          const disabled = !selected && lines.length >= MAX_LINES;
          return (
            <label
              key={node.id}
              htmlFor={`my-line-${node.id}`}
              className="flex items-start gap-4 rounded-element bg-background p-4 text-13"
            >
              <Checkbox
                id={`my-line-${node.id}`}
                checked={selected}
                disabled={disabled}
                onCheckedChange={() => toggle(node.id)}
              />
              <span>
                <span className="block font-bold">{node.name}</span>
                <span className="block text-2xs capitalize text-muted-foreground">
                  {node.artifact_kind?.replace('_', ' ') ?? node.node_kind}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      <label htmlFor="my-lines-theme" className="flex items-start gap-4 text-13 leading-relaxed">
        <Checkbox
          id="my-lines-theme"
          checked={themeEnabled}
          onCheckedChange={(value) => setDraftThemeEnabled(value === true)}
        />
        <span>Use My Lines as an optional secondary theme on eligible pages.</span>
      </label>
      <div className="flex items-center gap-4">
        <Button type="button" loading={savePreferences.isPending} onClick={save}>
          Save My Lines
        </Button>
        <span className="text-2xs text-muted-foreground">
          {lines.length}/{MAX_LINES} selected
        </span>
      </div>
    </section>
  );
}
