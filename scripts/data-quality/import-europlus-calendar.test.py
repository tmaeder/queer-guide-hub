import importlib.util
import sys
sys.dont_write_bytecode = True
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('europlus', Path(__file__).with_name('import-europlus-calendar.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def sample_grid(entries):
    html = '<table><tr><th id="sheetR0"></th><td colspan="2" rowspan="2"></td><td class="freezebar-cell"></td><td colspan="34">January</td></tr>'
    html += '<tr><th id="sheetR1"></th><td class="freezebar-cell"></td>' + '<td>M</td><td colspan="2"></td>' * 12 + '</tr>'
    for day in range(1, 32):
        html += f'<tr><th id="sheetR{day+1}"></th>'
        for month in range(1, 13):
            text = entries.get((month, day), '')
            html += f'<td>{day}</td><td>M</td><td>{text}</td>'
        html += '</tr>'
    return m.Grid(html + '</table>')


class ImportTests(unittest.TestCase):
    def test_merged_cells_and_freeze_bars_preserve_coordinates(self):
        g = m.Grid('<tr><th id="xR0"></th><td rowspan="2" colspan="2">A</td><td class="freezebar-cell"></td><td>B</td></tr><tr><th id="xR1"></th><td>C</td></tr>')
        self.assertEqual(g.at(2, 2), 'C')
        self.assertEqual(g.at(2, 1), 'A')

    def test_google_redirect_is_unwrapped_and_unsafe_schemes_rejected(self):
        self.assertEqual(m.unwrap('https://www.google.com/url?q=https%3A%2F%2Fexample.org%2Fx&sa=D'), 'https://example.org/x')
        self.assertIsNone(m.unwrap('javascript:alert(1)'))

    def test_consecutive_days_merge_but_separate_occurrences_remain(self):
        link = '<a href="https://example.org/event">Berlin</a>'
        rows = m.calendar(sample_grid({(2, 1): link, (2, 2): link, (2, 5): link}), 2027, 'x')
        self.assertEqual(len(rows), 2)
        self.assertEqual((rows[0]['start_date'], rows[0]['end_date']), ('2027-02-01', '2027-02-02'))
        self.assertIsNone(rows[0]['name'])
        self.assertIsNone(rows[0]['country'])

    def test_invalid_dates_never_imported(self):
        rows = m.calendar(sample_grid({(2, 29): 'Berlin', (2, 30): 'Berlin'}), 2027, 'x')
        self.assertEqual(rows, [])
        rows = m.calendar(sample_grid({(2, 29): 'Berlin'}), 2024, 'x')
        self.assertEqual(rows[0]['start_date'], '2024-02-29')

    def test_recurring_named_lab_parties_are_separate(self):
        rows = m.calendar(sample_grid({(1, 1): 'LAB DANCE', (1, 2): 'LAB DANCE'}), 2027, 'x', True)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]['name'], 'LAB DANCE')
        self.assertTrue(all(r['review_reasons'] for r in rows))

    def test_sql_is_review_gated_and_delimiter_protected(self):
        sql = m.sql_for([{'name': "Club's name"}])
        self.assertIn("'needs_review'", sql)
        self.assertIn("'pending_review'", sql)
        self.assertIn('where not exists', sql)
        self.assertNotIn("'approved'", sql)
        with self.assertRaises(ValueError):
            m.sql_for([{'name': '$europlus$'}])


if __name__ == '__main__':
    unittest.main()
