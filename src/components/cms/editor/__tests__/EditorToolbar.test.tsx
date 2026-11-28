/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { EditorToolbar } from '../EditorToolbar';

function stubEditor(active: string[] = []) {
  const calls: string[] = [];
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_t, prop: string) =>
        prop === 'run'
          ? () => true
          : (...args: unknown[]) => {
              calls.push(`${prop}${args.length ? JSON.stringify(args) : ''}`);
              return chain;
            },
    },
  );
  const editor = {
    isActive: (name: string | object) => typeof name === 'string' && active.includes(name),
    chain: () => chain,
    getAttributes: () => ({}),
    commands: { setYoutubeVideo: vi.fn() },
  };
  return { editor: editor as never, calls };
}

const mount = (editor: never) =>
  render(
    <TooltipProvider>
      <EditorToolbar editor={editor} />
    </TooltipProvider>,
  );

describe('EditorToolbar', () => {
  it('renders nothing without an editor', () => {
    const { container } = render(<EditorToolbar editor={null as never} />);
    expect(container.firstChild).toBeNull();
  });

  it('names every control and reports pressed state for toggles', () => {
    const { editor } = stubEditor(['bold']);
    mount(editor);
    const bar = screen.getByRole('toolbar', { name: 'Text formatting' });
    for (const b of within(bar).getAllByRole('button')) {
      expect(b).toHaveAccessibleName();
    }
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps specialist tools behind an expandable disclosure', () => {
    const { editor } = stubEditor();
    mount(editor);
    expect(screen.queryByRole('button', { name: 'Embed YouTube video' })).toBeNull();
    const more = screen.getByRole('button', { name: 'More formatting' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: 'Fewer tools' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Embed YouTube video' })).toBeTruthy();
  });

  it('has one tab stop and moves with arrow keys', () => {
    const { editor, calls } = stubEditor();
    mount(editor);
    const bar = screen.getByRole('toolbar');
    const buttons = within(bar).getAllByRole('button');
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    buttons[0].focus();
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Italic' }));
    fireEvent.keyDown(bar, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More formatting' }));
    fireEvent.keyDown(bar, { key: 'Home' });
    fireEvent.click(document.activeElement as HTMLElement);
    expect(calls).toContain('toggleBold');
  });
});
