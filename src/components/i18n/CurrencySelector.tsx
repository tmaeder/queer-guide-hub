import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Wallet } from '@/components/icons';
import { InlineSelect } from '@/components/i18n/InlineSelect';

import { listFrom } from '@/hooks/usePageFetchers';
import { useCurrency } from '@/hooks/useCurrency';

interface CurrencyRow {
  code: string;
  symbol: string | null;
}

export function CurrencySelector() {
  const { currency, setCurrency } = useCurrency();
  const { t } = useTranslation();

  const { data: currencies = [] } = useQuery({
    queryKey: ['currencies-list'],
    queryFn: () =>
      listFrom<CurrencyRow>('currencies', 'code, symbol', { col: 'code' }).catch(() => []),
    staleTime: Infinity,
  });

  if (!currencies.length) return null;

  return (
    <InlineSelect
      icon={Wallet}
      label={t('i18n.selectCurrency', 'Select currency')}
      value={currency}
      display={currency}
      onChange={setCurrency}
    >
      {currencies.map((c) => (
        <option key={c.code} value={c.code} className="bg-background text-foreground">
          {c.code}
          {c.symbol && c.symbol !== c.code ? ` (${c.symbol})` : ''}
        </option>
      ))}
    </InlineSelect>
  );
}
