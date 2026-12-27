import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { CrisisBar } from '@/components/help/CrisisBar';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { SOS_GUIDE } from '@/components/safety/sosGuideContent';
import { SosPushCard } from '@/components/safety/SosPushCard';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { useGeoCountry } from '@/hooks/useGeoCountry';
import { useMeta } from '@/hooks/useMeta';
import { SOS_SETTINGS_PATH } from '@/hooks/useSosContacts';

/**
 * /sos: what an SOS does and does not do. Someone who was just chosen as a
 * contact arrives with ?for=contact and reads their part first. Static on
 * purpose, like the other crisis pages.
 */
export default function SosGuide() {
  const { i18n } = useTranslation();
  const { user } = useAuth();
  const { country } = useGeoCountry();
  const [params] = useSearchParams();
  const [picked, setPicked] = useState<'en' | 'de' | null>(null);
  const lang = picked ?? (i18n.language?.startsWith('de') ? 'de' : 'en');
  const guide = SOS_GUIDE[lang];
  const contactFirst = params.get('for') === 'contact';
  const sections = contactFirst
    ? [...guide.sections].sort((a, b) => Number(b.id === 'contact') - Number(a.id === 'contact'))
    : guide.sections;

  useMeta({ title: guide.title, description: guide.intro, canonicalPath: '/sos', noIndex: true });

  return (
    <PageContainer size="reading">
      <div className="flex flex-col gap-8" lang={lang}>
        <CrisisBar country={country} />
        <header className="flex flex-col gap-4">
          <div className="flex gap-2">
            {(['de', 'en'] as const).map((l) => (
              <Button
                key={l}
                size="sm"
                lang={l}
                variant={l === lang ? 'default' : 'soft'}
                aria-pressed={l === lang}
                onClick={() => setPicked(l)}
              >
                {l === 'de' ? 'Deutsch' : 'English'}
              </Button>
            ))}
          </div>
          <h1 className="font-display text-display leading-none">{guide.title}</h1>
          <p className="text-body-lg">{guide.intro}</p>
          <p className="text-body-lg font-bold">{guide.notEmergency}</p>
        </header>
        {sections.map((s) => (
          <section key={s.id} aria-labelledby={`sos-${s.id}`} className="flex flex-col gap-4">
            <h2 id={`sos-${s.id}`} className="text-headline">
              {s.title}
            </h2>
            <ul className="flex list-disc flex-col gap-2 pl-6 text-body-lg">
              {s.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            {user && s.id === 'contact' && <SosPushCard />}
            {user && s.id === 'sender' && (
              <Button asChild className="self-start">
                <LocalizedLink to={SOS_SETTINGS_PATH}>{guide.chooseContacts}</LocalizedLink>
              </Button>
            )}
          </section>
        ))}
      </div>
    </PageContainer>
  );
}
