import { useTranslation } from 'react-i18next';
import { RiskMark } from '@/components/health/RiskMark';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { transmissionRiskVisual } from '@/lib/stiRisk';
import { PRACTICE_DESCRIPTIONS } from '@/lib/stiGuide/practiceLookup';
import type { Cell, Practice, Sti } from '@/lib/stiGuideModel';

export interface StiTestingRow {
  test_kind: string;
  earliest_weeks: number | null;
  symptoms_only: boolean;
}

interface Props {
  open: { sti: Sti; practice: Practice; cell: Cell | undefined } | null;
  methods: { slug: string; label: string }[];
  testing: StiTestingRow[];
  onClose: () => void;
}

/** One STI chart cell, opened: risk, source, protection and when to test. */
export function StiCellPanel({ open, methods, testing, onClose }: Props) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const cell = open?.cell;
  const v = cell ? transmissionRiskVisual(cell.risk) : null;

  return (
    <Sheet open={open !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side={isMobile ? 'bottom' : 'right'}>
        {open && (
          <>
            <SheetHeader>
              <SheetTitle>
                {open.sti.name} · {open.practice.label}
              </SheetTitle>
              <SheetDescription>{PRACTICE_DESCRIPTIONS[open.practice.slug]}</SheetDescription>
            </SheetHeader>
            <div className="mt-4 flex flex-col gap-4 text-13 leading-relaxed">
              {cell && v ? (
                <>
                  <p className="flex items-center gap-2">
                    <RiskMark risk={cell.risk} blood={cell.blood} label />
                  </p>
                  <p>{v.meaning}</p>
                  {cell.blood && (
                    <p>
                      {t(
                        'stiGuide.bloodMeaning',
                        'Risk exists — or rises sharply — when blood is involved (fisting, menstruation, lesions, slamming).',
                      )}
                    </p>
                  )}
                  <p className="text-2xs uppercase tracking-label text-muted-foreground">
                    {t('stiGuide.source', 'Source')}: {cell.source ?? 'Depistage.be'}
                  </p>
                </>
              ) : (
                <p>
                  {t(
                    'stiGuide.noRouteLong',
                    'No documented route for this practice. That is not proof of zero risk.',
                  )}
                </p>
              )}
              {methods.length > 0 && (
                <div>
                  <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
                    {t('stiGuide.protectsAgainst', 'Protects against {{name}}', {
                      name: open.sti.name,
                    })}
                  </p>
                  <p className="mt-1">{methods.map((m) => m.label).join(' · ')}</p>
                </div>
              )}
              {testing.length > 0 && (
                <div>
                  <p className="text-2xs font-bold uppercase tracking-label text-muted-foreground">
                    {t('stiGuide.whenToTestShort', 'When to test')}
                  </p>
                  <ul className="m-0 mt-1 list-none p-0">
                    {testing.map((row) => (
                      <li key={row.test_kind}>
                        {row.test_kind}:{' '}
                        {row.symptoms_only
                          ? t('stiGuide.symptomsOnly', 'Only when symptoms are present')
                          : t('stiGuide.fromWeekN', 'from week {{n}}', { n: row.earliest_weeks })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
