/**
 * 3-step onboarding to seed personalization bias vector.
 * Routed at /onboarding/search.
 *   Step 1: pick interests (the shared InterestPicker, saved per tap)
 *   Step 2: pick home city (autocomplete)
 *   Step 3: pick languages
 */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useProfile, type Profile } from '@/hooks/useProfile';
import { fetchAutocomplete } from '@/lib/searchClient';
import { Button } from '@/components/ui/button';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageContainer } from '@/components/layout/PageContainer';
import { SPOKEN_LANGUAGES as LANGS } from '@/lib/searchVibes';
import { InterestPicker } from '@/components/people/InterestPicker';
import { sanitizeRedirect } from '@/lib/authRedirect';

export default function SearchPersonalization() {
  const { user } = useAuth();
  const { updateProfile } = useProfile();
  const navigate = useNavigate();
  const { t } = useTranslation();
  // Onboarding passes the page the user was headed to before signing up.
  const [searchParams] = useSearchParams();
  const done = () => navigate(sanitizeRedirect(searchParams.get('redirect')) ?? '/');
  const [step, setStep] = useState(1);
  const [cityQuery, setCityQuery] = useState('');
  const [cityChoice, setCityChoice] = useState<{ id: string; title: string } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [citySuggestions, setCitySuggestions] = useState<any[]>([]);
  const browserLang = useMemo(
    () => (typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'en'),
    [],
  );
  const [langs, setLangs] = useState<string[]>([
    browserLang in { en: 1, de: 1, es: 1, fr: 1 } ? browserLang : 'en',
  ]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (cityQuery.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
      setCitySuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      fetchAutocomplete(cityQuery, ['cities'], 5)
        .then(setCitySuggestions)
        .catch(() => setCitySuggestions([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [cityQuery]);

  const toggleLang = (l: string) =>
    setLangs((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]));

  const submit = async () => {
    if (!user) {
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      // Interests were saved per tap in step 1 (user_interests); home city goes
      // in `location`, languages in `languages`. Search reads these at query time.
      await updateProfile({
        languages: langs,
        ...(cityChoice?.title ? { location: cityChoice.title } : {}),
      } as Partial<Profile>);
      done();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContainer size="form">
      <Card>
        <CardHeader>
          <CardTitle>{t('onboarding.search.title', 'Personalize your search')}</CardTitle>
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground">
              {t('onboarding.search.progress', {
                defaultValue: 'Step {{n}} of {{total}}',
                n: step,
                total: 3,
              })}
            </p>
            <Button variant="ghost" size="sm" onClick={done}>
              {t('onboarding.search.skip', 'Skip')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {step === 1 && (
            <div className="space-y-4">
              <InterestPicker className="p-0 shadow-none" />
              <div className="flex justify-end">
                <Button onClick={() => setStep(2)}>{t('onboarding.search.next', 'Next')}</Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <label htmlFor="onboarding-city">
                {t('onboarding.search.city', "What's your home city?")}
              </label>
              <Input
                id="onboarding-city"
                placeholder="Berlin, Madrid, ..."
                value={cityQuery}
                onChange={(e) => {
                  setCityQuery(e.target.value);
                  setCityChoice(null);
                }}
              />
              {citySuggestions.length > 0 && !cityChoice && (
                <div className="rounded-element bg-muted divide-y">
                  {citySuggestions.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className="block w-full text-left px-4 py-2 hover:bg-muted"
                      onClick={() => {
                        setCityChoice({ id: c.id, title: c.title });
                        setCityQuery(c.title);
                      }}
                    >
                      {c.title}{' '}
                      {c.country ? (
                        <span className="text-muted-foreground">— {c.country}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(1)}>
                  {t('onboarding.search.back', 'Back')}
                </Button>
                <Button onClick={() => setStep(3)}>{t('onboarding.search.next', 'Next')}</Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p>{t('onboarding.search.languages', 'What languages should we search in?')}</p>
              <div className="flex flex-wrap gap-2">
                {LANGS.map((l) => (
                  <ToggleChip
                    key={l.code}
                    pressed={langs.includes(l.code)}
                    onPressedChange={() => toggleLang(l.code)}
                  >
                    {l.label}
                  </ToggleChip>
                ))}
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(2)}>
                  {t('onboarding.search.back', 'Back')}
                </Button>
                <Button onClick={submit} disabled={submitting || langs.length === 0}>
                  {submitting
                    ? t('onboarding.search.saving', 'Saving…')
                    : t('onboarding.search.finish', 'Finish')}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
