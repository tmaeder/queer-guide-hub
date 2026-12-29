import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Block, HandbookPage } from '@/lib/handbook/handbook';

const LINK = 'underline underline-offset-4';

/** Bold, code and links. An address of ours in code marks opens that page. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g).map((part, i) => {
    if (part.startsWith('**') && part.length > 4)
      return <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    if (part.startsWith('`') && part.length > 2) {
      const code = part.slice(1, -1);
      const node = <code className="font-mono text-13">{code}</code>;
      return /^\/[a-z][a-z0-9/-]*$/.test(code) ? (
        <Link key={i} to={code} className={LINK}>
          {node}
        </Link>
      ) : (
        <Fragment key={i}>{node}</Fragment>
      );
    }
    const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
    if (link && /^https:\/\//.test(link[2]))
      return (
        <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" className={LINK}>
          {link[1]}
        </a>
      );
    return <Fragment key={i}>{link ? link[1] : part}</Fragment>;
  });
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level}` as 'h3' | 'h4';
      return <Tag className="text-15 font-bold">{inline(block.text)}</Tag>;
    }
    case 'note':
      return (
        <p className="rounded-element bg-muted p-4 text-sm font-medium">{inline(block.text)}</p>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag className={`flex flex-col gap-2 pl-6 ${block.ordered ? 'list-decimal' : 'list-disc'}`}>
          {block.items.map((item, i) => (
            <li key={i}>{inline(item)}</li>
          ))}
        </Tag>
      );
    }
    case 'table':
      return (
        <Table>
          <TableHeader>
            <TableRow>
              {block.head.map((cell, i) => (
                <TableHead key={i} scope="col">
                  {inline(cell)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {block.rows.map((row, i) => (
              <TableRow key={i}>
                {row.map((cell, j) => (
                  <TableCell key={j} className="align-top">
                    {inline(cell)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      );
    case 'paragraph':
      return (
        <p>
          {block.lines.map((line, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              {inline(line)}
            </Fragment>
          ))}
        </p>
      );
  }
}

export function HandbookContent({ page }: { page: HandbookPage }) {
  return (
    <article className="flex max-w-reading flex-col gap-8 text-15">
      {page.sections.map((section) => (
        <section
          key={section.id}
          aria-labelledby={section.id || undefined}
          className="flex flex-col gap-4"
        >
          {section.id && (
            <h2 id={section.id} tabIndex={-1} className="scroll-mt-20 text-title font-bold">
              {inline(section.title)}
            </h2>
          )}
          {section.blocks.map((block, i) => (
            <BlockView key={i} block={block} />
          ))}
        </section>
      ))}
    </article>
  );
}
