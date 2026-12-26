/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/hooks/usePageFetchers', () => ({ listFromWhere: vi.fn().mockResolvedValue([]) }));
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('@/hooks/useAddressResolver', () => ({
  useAddressResolver: () => ({ resolveAddress: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { CityAutocompleteField } from '../CityAutocompleteField';
import { listFromWhere } from '@/hooks/usePageFetchers';

const field = { name: 'city', label: 'City', type: 'city_autocomplete' } as never;

describe('CityAutocompleteField', () => {
  beforeEach(() => {
    vi.mocked(listFromWhere).mockReset().mockResolvedValue([]);
    rpc.mockReset().mockResolvedValue({ data: [], error: null });
  });
  it('resolves an existing city outside the capped option list without changing the record', async () => {
    vi.mocked(listFromWhere).mockImplementation(async (_table, _select, filters) =>
      filters.some((filter) => filter.col === 'id' && filter.val === 'linked-city')
        ? [
            {
              id: 'linked-city',
              name: 'West Hollywood',
              country_id: 'us',
              region_code: 'US-CA',
              countries: { name: 'United States', code: 'US' },
            },
          ]
        : [
            {
              id: 'first-page-city',
              name: 'Aardvark',
              country_id: 'us',
              countries: { name: 'United States', code: 'US' },
            },
          ],
    );
    const onChange = vi.fn(),
      setFields = vi.fn();
    render(
      <CityAutocompleteField
        field={
          {
            ...(field as object),
            relatedFields: { city_id: 'city_id', country_id: 'country_id' },
          } as never
        }
        value={undefined}
        allValues={{ city_id: 'linked-city', country_id: 'us' }}
        onChange={onChange}
        setFields={setFields}
      />,
    );
    expect(await screen.findByText('West Hollywood')).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    expect(setFields).not.toHaveBeenCalled();
  });

  it('renders', () => {
    const { container } = render(
      <CityAutocompleteField field={field} value="" onChange={vi.fn()} />,
    );
    expect(container).toBeTruthy();
  });

  it('shows the codes of the LINKED twin, not the first same-name match', async () => {
    vi.mocked(listFromWhere).mockResolvedValueOnce([
      {
        id: 'me',
        name: 'Portland',
        country_id: 'us',
        region_code: 'US-ME',
        countries: { name: 'United States', code: 'US' },
      },
      {
        id: 'or',
        name: 'Portland',
        country_id: 'us',
        region_code: 'US-OR',
        countries: { name: 'United States', code: 'US' },
      },
    ]);
    const twinField = {
      ...(field as object),
      relatedFields: { city_id: 'city_id', country_id: 'country_id' },
    } as never;
    render(
      <CityAutocompleteField
        field={twinField}
        value="Portland"
        onChange={vi.fn()}
        allValues={{ city_id: 'or', country_id: 'us' }}
      />,
    );
    expect(await screen.findByText('US-OR')).toBeInTheDocument();
    expect(screen.queryByText('US-ME')).not.toBeInTheDocument();
  });

  describe('search', () => {
    const geneva = (code: string, region: string) => ({
      id: `geneva-${code}`,
      name: 'Geneva',
      country_id: 'us',
      country_name: 'United States',
      country_code: 'US',
      region_code: `US-${code}`,
      region_name: region,
      exact: true,
    });
    const linked = {
      ...(field as object),
      relatedFields: { city_id: 'city_id', country_id: 'country_id', country: 'country' },
    } as never;

    async function type(text: string, props: Record<string, unknown> = {}) {
      const user = userEvent.setup();
      const onChange = vi.fn();
      const setFields = vi.fn();
      render(
        <CityAutocompleteField
          field={linked}
          value=""
          allValues={{}}
          onChange={onChange}
          setFields={setFields}
          {...props}
        />,
      );
      await user.click(screen.getByRole('combobox'));
      await user.type(screen.getByPlaceholderText('Search or create a city...'), text);
      return { user, onChange, setFields };
    }

    it('offers Geneva in Alabama, New York and Illinois, told apart by region, and no "Create"', async () => {
      rpc.mockResolvedValue({
        data: [geneva('IL', 'Illinois'), geneva('NY', 'New York'), geneva('AL', 'Alabama')],
        error: null,
      });
      const { user, onChange, setFields } = await type('Geneva', {
        allValues: { country_id: 'us' },
      });
      expect(await screen.findByText('Alabama, United States')).toBeVisible();
      expect(screen.getByText('New York, United States')).toBeVisible();
      expect(screen.getByText('Illinois, United States')).toBeVisible();
      expect(screen.queryByText(/Create:/)).not.toBeInTheDocument();
      expect(rpc).toHaveBeenLastCalledWith('search_canonical_cities', {
        p_query: 'Geneva',
        p_country_id: 'us',
      });

      await user.click(screen.getByText('Alabama, United States'));
      expect(onChange).toHaveBeenCalledWith('Geneva');
      expect(setFields).toHaveBeenCalledWith({
        city_id: 'geneva-AL',
        country_id: 'us',
        country: 'United States',
      });
    });

    it('does not offer "Create" while the search is running', async () => {
      rpc.mockReturnValue(new Promise(() => {}));
      await type('Geneva');
      expect(await screen.findByText('Searching cities…')).toBeVisible();
      await waitFor(() => expect(rpc).toHaveBeenCalled());
      expect(screen.queryByText(/Create:/)).not.toBeInTheDocument();
    });

    it('does not offer "Create" when the search failed', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
      await type('Geneva');
      expect(await screen.findByText(/The city search failed/)).toBeVisible();
      expect(screen.queryByText(/Create:/)).not.toBeInTheDocument();
    });

    it('offers "Create" once the search found no city of this name', async () => {
      rpc.mockResolvedValue({
        data: [{ ...geneva('WI', 'Wisconsin'), name: 'Genoa City', exact: false }],
        error: null,
      });
      await type('Genoa');
      expect(await screen.findByText(/Create:/)).toBeVisible();
      expect(screen.getByText('Wisconsin, United States')).toBeVisible();
    });
  });
});
