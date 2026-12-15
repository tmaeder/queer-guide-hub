import { useTranslation } from 'react-i18next';
import { useCurrency } from '@/hooks/useCurrency';
import { useFxRates } from '@/hooks/useFxRates';
import { tourPrice, type TourDeparture } from '@/lib/tours';

export function useTourPrice(tour: TourDeparture) {
  const { i18n } = useTranslation();
  const { currency } = useCurrency();
  const { data: rates } = useFxRates();
  const locale = i18n.language || 'en';
  return {
    price: tourPrice(tour, locale, currency, rates),
    original: tourPrice(tour, locale),
  };
}
