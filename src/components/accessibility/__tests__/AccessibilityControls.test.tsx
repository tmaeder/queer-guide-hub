/** @vitest-environment jsdom */
import { beforeEach, describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessibilityProvider } from '@/hooks/useAccessibility';
import { AccessibilityControls } from '../AccessibilityControls';

const toggles = [
  ['High Contrast Mode', 'high-contrast', 'highContrast'],
  ['Enhanced Focus Indicators', 'enhanced-focus', 'focusIndicators'],
  ['Reduce Motion', 'reduce-motion', 'reduceMotion'],
  ['Screen Reader Optimized', 'screen-reader-optimized', 'screenReaderOptimized'],
] as const;
function mount() {
  return render(
    <AccessibilityProvider>
      <AccessibilityControls />
    </AccessibilityProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = '';
});
describe('AccessibilityControls', () => {
  it('renders the controls against the actual settings contract', () => {
    mount();
    expect(screen.getByRole('combobox', { name: 'Font Size' })).toBeInTheDocument();
    for (const [label] of toggles)
      expect(screen.getByRole('switch', { name: label })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Reset to Defaults' })).toBeInTheDocument();
  });

  it('applies and persists all switches, then resets their classes', () => {
    mount();
    for (const [label, className] of toggles) {
      fireEvent.click(screen.getByRole('switch', { name: label }));
      expect(screen.getByRole('switch', { name: label })).toBeChecked();
      expect(document.documentElement).toHaveClass(className);
    }
    const saved = JSON.parse(localStorage.getItem('accessibility-settings')!);
    for (const [, , key] of toggles) expect(saved[key]).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }));
    for (const [label, className] of toggles) {
      expect(screen.getByRole('switch', { name: label })).not.toBeChecked();
      expect(document.documentElement).not.toHaveClass(className);
    }
  });

  it('switches from extra-large back to medium without leaving a stray class', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole('combobox', { name: 'Font Size' }));
    await user.click(await screen.findByRole('option', { name: 'Extra Large' }));
    expect(document.documentElement).toHaveClass('font-size-extra-large');
    await user.click(screen.getByRole('combobox', { name: 'Font Size' }));
    await user.click(await screen.findByRole('option', { name: 'Medium (Default)' }));
    expect(document.documentElement).toHaveClass('font-size-medium');
    expect(document.documentElement).not.toHaveClass('font-size-extra-large');
    expect(document.documentElement).not.toHaveClass('-large');
  });
});
