/** @vitest-environment jsdom */
import { describe, it, expect, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { ScrollArea } from '../scroll-area';

describe('ScrollArea CSP', () => {
  afterEach(() => document.querySelectorAll('script[data-test-nonce]').forEach((s) => s.remove()));

  it("stamps the response nonce on Radix's injected <style>", () => {
    const s = document.createElement('script');
    s.setAttribute('data-test-nonce', '');
    s.nonce = 'abc123';
    document.head.appendChild(s);
    const { container } = render(<ScrollArea>content</ScrollArea>);
    const style = container.querySelector('style');
    expect(style).not.toBeNull();
    expect(style!.nonce).toBe('abc123');
  });
});

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../select';

describe('Select CSP', () => {
  it("stamps the response nonce on the open listbox's injected <style>", () => {
    const s = document.createElement('script');
    s.setAttribute('data-test-nonce', '');
    s.nonce = 'abc123';
    document.head.appendChild(s);
    render(
      <Select open value="a">
        <SelectTrigger aria-label="x">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>,
    );
    const styles = Array.from(document.body.querySelectorAll('style'));
    const radix = styles.find((st) => st.textContent?.includes('data-radix-select-viewport'));
    expect(radix).toBeTruthy();
    expect(radix!.nonce).toBe('abc123');
    s.remove();
  });
});
