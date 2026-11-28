import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  List,
  ListOrdered,
  Quote,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Link,
  Image,
  Table as TableIcon,
  Minus,
  Code,
  Highlighter,
  Paintbrush,
  Code2,
} from '@/components/icons';
import { Youtube } from '@/components/icons/brand';

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

interface EditorToolbarProps {
  editor: Editor | null;
}

/* ------------------------------------------------------------------ */
/*  Toolbar button                                                     */
/* ------------------------------------------------------------------ */

interface TBProps {
  icon: React.ReactNode;
  label: string;
  /** Toggle buttons report pressed state; action buttons leave this undefined. */
  isActive?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Every control carries its own accessible name and, for toggles, its pressed
 * state. The tooltip is a sighted-mouse convenience only — it is not the name
 * (live inspection found the icon-only buttons had no name at all).
 */
function ToolbarButton({ icon, label, isActive, disabled, onClick }: TBProps) {
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={isActive === undefined ? undefined : isActive}
          data-toolbar-item=""
          tabIndex={-1}
          disabled={disabled}
          onClick={onClick}
          className={`inline-flex items-center justify-center w-10 h-10 rounded-element border-0 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:w-4 [&_svg]:h-4 [&_svg]:flex-shrink-0 ${
            disabled ? 'opacity-40 cursor-default' : 'cursor-pointer'
          } ${
            isActive
              ? 'bg-primary text-primary-foreground hover:bg-primary/90'
              : 'bg-transparent text-muted-foreground hover:bg-muted'
          }`}
        >
          <span aria-hidden className="contents">
            {icon}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ */
/*  Divider between toolbar sections                                   */
/* ------------------------------------------------------------------ */

function ToolbarDivider() {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="self-stretch w-px mx-1 my-1 bg-border"
    />
  );
}

/*
 * WAI-ARIA toolbar keyboard model: one Tab stop, arrows move between
 * controls, Home/End jump to the ends.
 */
const toolbarItems = (root: Element | null) =>
  Array.from(root?.querySelectorAll<HTMLButtonElement>('[data-toolbar-item]') ?? []).filter(
    (b) => !b.disabled,
  );

/** Keep exactly one control tabbable (runs on every commit via a callback ref). */
function ensureOneTabStop(root: HTMLDivElement | null) {
  const list = toolbarItems(root);
  if (list.length && !list.some((b) => b.tabIndex === 0)) list[0].tabIndex = 0;
}

function onToolbarKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
  const list = toolbarItems(e.currentTarget);
  const i = list.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  let next = -1;
  if (e.key === 'ArrowRight') next = (i + 1) % list.length;
  else if (e.key === 'ArrowLeft') next = (i - 1 + list.length) % list.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = list.length - 1;
  if (next < 0) return;
  e.preventDefault();
  list.forEach((b, j) => (b.tabIndex = j === next ? 0 : -1));
  list[next].focus();
}

function onToolbarFocus(e: React.FocusEvent<HTMLDivElement>) {
  const t = e.target as HTMLElement;
  if (!t.hasAttribute('data-toolbar-item')) return;
  toolbarItems(e.currentTarget).forEach((b) => (b.tabIndex = b === t ? 0 : -1));
}

/* ------------------------------------------------------------------ */
/*  Main toolbar                                                       */
/* ------------------------------------------------------------------ */

export function EditorToolbar({ editor }: EditorToolbarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  if (!editor) return null;

  /* ---- helpers ---- */

  const setLink = () => {
    const previousUrl = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Enter URL', previousUrl ?? 'https://');
    if (url === null) return; // cancelled
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  const addImage = () => {
    const url = window.prompt('Enter image URL');
    if (!url) return;
    editor.chain().focus().setImage({ src: url }).run();
  };

  const addYoutube = () => {
    const url = window.prompt('Enter YouTube video URL');
    if (!url) return;
    editor.commands.setYoutubeVideo({ src: url });
  };

  const insertTable = () => {
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  };

  const setColor = () => {
    const color = window.prompt(
      'Enter a CSS color (e.g. red, hsl(0 0% 50%), or a hex code)',
      (editor.getAttributes('textStyle').color as string | undefined) ?? '',
    );
    if (color === null) return;
    if (color === '') {
      editor.chain().focus().unsetColor().run();
      return;
    }
    editor.chain().focus().setColor(color).run();
  };

  const heading = (level: 1 | 2 | 3 | 4) => (
    <ToolbarButton
      key={level}
      icon={[null, <Heading1 />, <Heading2 />, <Heading3 />, <Heading4 />][level]}
      label={`Heading ${level}`}
      isActive={editor.isActive('heading', { level })}
      onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
    />
  );

  /* ---- render ---- */

  return (
    <div
      ref={ensureOneTabStop}
      role="toolbar"
      aria-label="Text formatting"
      onKeyDown={onToolbarKeyDown}
      onFocus={onToolbarFocus}
      className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-border bg-background rounded-t-container"
    >
      {/* ── Common: the formatting most text needs ──── */}
      <ToolbarButton
        icon={<Bold />}
        label="Bold"
        isActive={editor.isActive('bold')}
        onClick={() => editor.chain().focus().toggleBold().run()}
      />
      <ToolbarButton
        icon={<Italic />}
        label="Italic"
        isActive={editor.isActive('italic')}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      />
      <ToolbarDivider />
      {heading(2)}
      {heading(3)}
      <ToolbarDivider />
      <ToolbarButton
        icon={<List />}
        label="Bulleted list"
        isActive={editor.isActive('bulletList')}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      />
      <ToolbarButton
        icon={<ListOrdered />}
        label="Numbered list"
        isActive={editor.isActive('orderedList')}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      />
      <ToolbarButton
        icon={<Quote />}
        label="Quote"
        isActive={editor.isActive('blockquote')}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      />
      <ToolbarButton
        icon={<Link />}
        label={editor.isActive('link') ? 'Edit link' : 'Add link'}
        isActive={editor.isActive('link')}
        onClick={setLink}
      />
      <ToolbarDivider />
      <button
        type="button"
        data-toolbar-item=""
        tabIndex={-1}
        aria-expanded={moreOpen}
        aria-controls="editor-toolbar-more"
        onClick={() => setMoreOpen((o) => !o)}
        className="inline-flex items-center gap-1 h-10 px-2 rounded-element text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {moreOpen ? 'Fewer tools' : 'More formatting'}
      </button>

      {/* ── Specialist tools, disclosed on demand ───── */}
      {moreOpen && (
        <div
          id="editor-toolbar-more"
          role="group"
          aria-label="More formatting"
          className="contents"
        >
          <ToolbarDivider />
          <ToolbarButton
            icon={<UnderlineIcon />}
            label="Underline"
            isActive={editor.isActive('underline')}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          />
          <ToolbarButton
            icon={<Strikethrough />}
            label="Strikethrough"
            isActive={editor.isActive('strike')}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          />
          {heading(1)}
          {heading(4)}
          <ToolbarDivider />
          <ToolbarButton
            icon={<AlignLeft />}
            label="Align left"
            isActive={editor.isActive({ textAlign: 'left' })}
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
          />
          <ToolbarButton
            icon={<AlignCenter />}
            label="Align centre"
            isActive={editor.isActive({ textAlign: 'center' })}
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
          />
          <ToolbarButton
            icon={<AlignRight />}
            label="Align right"
            isActive={editor.isActive({ textAlign: 'right' })}
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
          />
          <ToolbarDivider />
          <ToolbarButton icon={<Image />} label="Insert image" onClick={addImage} />
          <ToolbarButton icon={<TableIcon />} label="Insert table" onClick={insertTable} />
          <ToolbarButton
            icon={<Minus />}
            label="Horizontal rule"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
          />
          <ToolbarButton icon={<Youtube />} label="Embed YouTube video" onClick={addYoutube} />
          <ToolbarDivider />
          <ToolbarButton
            icon={<Code />}
            label="Inline code"
            isActive={editor.isActive('code')}
            onClick={() => editor.chain().focus().toggleCode().run()}
          />
          <ToolbarButton
            icon={<Code2 />}
            label="Code block"
            isActive={editor.isActive('codeBlock')}
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          />
          <ToolbarButton
            icon={<Highlighter />}
            label="Highlight"
            isActive={editor.isActive('highlight')}
            onClick={() => editor.chain().focus().toggleHighlight().run()}
          />
          <ToolbarButton icon={<Paintbrush />} label="Text colour" onClick={setColor} />
        </div>
      )}
    </div>
  );
}
