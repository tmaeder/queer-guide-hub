import { useState } from 'react';
import { ChevronDown, Download, History, Pencil, SquareArrowOutUpRight } from '@/components/icons';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { AdminFullEditSheet } from './inline/AdminFullEditSheet';
import { RevisionHistorySheet } from './RevisionHistorySheet';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useAdminEditMode } from '@/hooks/useAdminEditMode';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { cmsEditPath } from '@/lib/cmsLinks';
import { getContentType } from '@/config/contentTypes';

/**
 * The staff control itself. Loaded lazily by `./AdminEditButton` only for staff
 * and content owners — see that file for why. It deliberately does NOT call
 * `usePageEntity`: the gate does that for every visitor, and a second
 * publisher here would clear the entity on its own unmount.
 */
export interface AdminEditButtonProps {
  contentType: string;
  contentId: string;
  contentName?: string;
  /** Current data for the content item — used to pre-fill the edit form */
  currentData?: Record<string, unknown>;
  /** When provided, the owner of this content can also edit (in addition to admins/moderators). */
  ownerUserId?: string | null;
  size?: 'sm' | 'default';
  onSaved?: () => void;
  /** Offer Excel/CSV export of this one record (every column) in the menu. */
  exportable?: boolean;
}

/**
 * The admin control group on a public page: edit here, or cross to the CMS.
 *
 * Crossing used to be impossible. An admin on a public page could open the
 * in-place sheet and nothing else — there was no link to the record in the
 * CMS, and the reason was structural: there is no `/admin/content/:type/:id`
 * route, because the editor is a modal owned by AdminShell. `cmsEditPath`
 * builds the `?edit=` URL that ContentListPanel now honours for every type.
 *
 * The pencil stays a one-click direct action — it is the common case and was
 * already on eight pages. Everything else hangs off the adjacent chevron so no
 * action row grows by four buttons.
 *
 * SHAPE. The actions are related but remain visually distinct without a seam:
 * each uses the shared rounded, tonal control surface and the small group gap
 * makes the two hit areas legible. This follows the subway system's rule that
 * controls are grouped by proximity and fill, not boxed together by hairlines.
 *
 * `focus-visible:relative focus-visible:z-10` is load-bearing on both halves:
 * the base button style is `ring-2 ring-offset-2`; lifting the focused control
 * keeps that indicator clear even when this compact group sits in a dense row.
 */
export default function AdminEditButtonImpl({
  contentType,
  contentId,
  contentName,
  currentData,
  ownerUserId,
  size = 'sm',
  onSaved,
  exportable = false,
}: AdminEditButtonProps) {
  const { canManageContent, loading } = useAdminRoles();
  const { pinned, setPinned } = useAdminEditMode();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const isOwner = Boolean(ownerUserId && user?.id && ownerUserId === user.id);
  const isStaff = canManageContent();
  if (loading || (!isStaff && !isOwner)) return null;

  const cmsPath = cmsEditPath(contentType, contentId);
  const exportConfig = exportable ? getContentType(contentType) : undefined;

  // Loaded on click: the exporter (and exceljs behind it) has no business in
  // a public page's bundle for the visitors who never see this menu.
  const exportRecord = async (format: 'Excel' | 'CSV') => {
    if (!exportConfig) return;
    try {
      const { exportContentRecord } =
        await import('@/components/cms/ContentListPanel/exportContentList');
      await exportContentRecord(exportConfig, contentId, format);
    } catch (err) {
      toast.error(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <>
      <TooltipProvider>
        <div className="inline-flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size={size}
                onClick={() => setOpen(true)}
                // The accessible name carries the "(Admin)" qualifier too. It
                // used to say only "Edit all fields" while the tooltip said
                // why the control exists, so the one piece of explanation was
                // the one piece a screen reader never got.
                aria-label="Edit all fields (Admin)"
                className={
                  isStaff ? 'rounded-element focus-visible:relative focus-visible:z-10' : undefined
                }
              >
                <Pencil size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Edit all fields (Admin)</TooltipContent>
          </Tooltip>

          {/* The owner of a piece of content is not staff: they may edit their
              own record, but the CMS, revision history and the site-wide inline
              edit mode are all staff tools. */}
          {isStaff && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size={size}
                      aria-label="More admin actions"
                      className="rounded-element px-2 focus-visible:relative focus-visible:z-10"
                    >
                      <ChevronDown size={16} />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>More admin actions</TooltipContent>
              </Tooltip>

              <DropdownMenuContent align="end" className="w-60">
                {/* Two groups, because the three actions are not the same kind
                    of thing. The first two act on THIS RECORD; the pin is a
                    site-wide, session-scoped mode (useAdminEditMode's PIN_KEY
                    in sessionStorage). A flat list is how someone turns on a
                    global mode believing it applies to the page in front of
                    them. */}
                <DropdownMenuLabel className="text-2xs uppercase tracking-wider text-muted-foreground">
                  This record
                </DropdownMenuLabel>
                {/* Null only for a content type that is not in the registry,
                    which would mean a stale type string on the page. */}
                {cmsPath && (
                  <DropdownMenuItem onSelect={() => navigate(cmsPath)}>
                    {/* `mr-2` because DropdownMenuItem has no `gap` of its own —
                        unlike Button, whose base style carries `gap-2`. 32 of
                        the repo's 72 menu items space their icon this way; this
                        one spaced it not at all, so the glyph sat flush against
                        the label. Fixed here rather than in the primitive,
                        which would double-space all 32. */}
                    <SquareArrowOutUpRight size={16} className="mr-2" />
                    Open in CMS
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                  <History size={16} className="mr-2" />
                  Revision history
                </DropdownMenuItem>
                {exportConfig && (
                  <>
                    <DropdownMenuItem onSelect={() => void exportRecord('Excel')}>
                      <Download size={16} className="mr-2" />
                      Export record (Excel)
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void exportRecord('CSV')}>
                      <Download size={16} className="mr-2" />
                      Export record (CSV)
                    </DropdownMenuItem>
                  </>
                )}

                <DropdownMenuSeparator />

                <DropdownMenuLabel className="text-2xs uppercase tracking-wider text-muted-foreground">
                  This page
                </DropdownMenuLabel>
                {/* No icon here on purpose. A checkbox item reserves its left
                    gutter for the check indicator, so an icon inside one is a
                    second glyph competing with the mark that actually carries
                    the state. */}
                <DropdownMenuCheckboxItem
                  checked={pinned}
                  onCheckedChange={(v) => setPinned(Boolean(v))}
                >
                  Inline edit mode
                  {/* Alt-hold is the fast path and nothing advertised it —
                      which is the discoverability problem the pin was added to
                      solve, one layer down. */}
                  <DropdownMenuShortcut>Alt</DropdownMenuShortcut>
                </DropdownMenuCheckboxItem>
                {/* The save contract for this surface, stated where it is
                    switched on: unlike the CMS editor there is no draft and no
                    Reset — each confirmed field goes straight to the live row. */}
                <p className="px-2 pb-2 pt-1 text-xs text-muted-foreground max-w-60">
                  Each field you confirm saves to the live page at once. Use Edit all fields for
                  drafting several changes.
                </p>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </TooltipProvider>

      <AdminFullEditSheet
        open={open}
        onOpenChange={setOpen}
        contentType={contentType}
        contentId={contentId}
        contentName={contentName}
        currentData={currentData}
        onSaved={onSaved}
      />
      {isStaff && (
        <RevisionHistorySheet
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          contentType={contentType}
          contentId={contentId}
          contentName={contentName}
          onReverted={onSaved}
        />
      )}
    </>
  );
}
