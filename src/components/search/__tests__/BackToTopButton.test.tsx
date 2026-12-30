import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, defaultOrVars?: string | Record<string, unknown>) =>
      typeof defaultOrVars === 'string' ? defaultOrVars : key,
  }),
}));

import { BackToTopButton } from '../BackToTopButton';

const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')!;
let frames: Map<number, FrameRequestCallback>;
function setScroll(y: number) {
  Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: y });
}
function flushFrame() {
  act(() => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((callback) => callback(0));
  });
}

beforeEach(() => {
  setScroll(0);
  frames = new Map();
  let nextId = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = nextId++;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'scrollY', originalScrollY);
});

describe('BackToTopButton', () => {
  it.each([0, 600, 601])('checks restored scroll position %i immediately on mount', (y) => {
    setScroll(y);
    render(<BackToTopButton />);
    expect(!!screen.queryByRole('button', { name: /Back to top/i })).toBe(y > 600);
    expect(window.requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('appears past 600px and scrolls to top on click', () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<BackToTopButton />);
    setScroll(800);
    act(() => window.dispatchEvent(new Event('scroll')));
    flushFrame();
    fireEvent.click(screen.getByRole('button', { name: /Back to top/i }));
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('samples a burst of 100 scroll events once per frame, including frame id zero', () => {
    let y = 0;
    const read = vi.fn(() => y);
    Object.defineProperty(window, 'scrollY', { configurable: true, get: read });
    render(<BackToTopButton />);
    read.mockClear();
    y = 800;
    act(() => {
      for (let i = 0; i < 100; i++) window.dispatchEvent(new Event('scroll'));
    });
    expect(read).not.toHaveBeenCalled();
    expect(window.requestAnimationFrame).toHaveBeenCalledOnce();
    expect(frames.size).toBe(1);
    flushFrame();
    expect(read).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: /Back to top/i })).toBeInTheDocument();
  });

  it('uses the latest position in a burst and keeps updating across later frames', () => {
    render(<BackToTopButton />);
    act(() => {
      for (const y of [800, 601, 600]) {
        setScroll(y);
        window.dispatchEvent(new Event('scroll'));
      }
    });
    flushFrame();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    setScroll(801);
    act(() => window.dispatchEvent(new Event('scroll')));
    flushFrame();
    expect(screen.getByRole('button')).toBeInTheDocument();
    setScroll(0);
    act(() => window.dispatchEvent(new Event('scroll')));
    flushFrame();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('removes the listener and cancels pending work on unmount', () => {
    const { unmount } = render(<BackToTopButton />);
    setScroll(800);
    act(() => window.dispatchEvent(new Event('scroll')));
    unmount();
    expect(window.cancelAnimationFrame).toHaveBeenCalledExactlyOnceWith(0);
    expect(frames.size).toBe(0);
    act(() => window.dispatchEvent(new Event('scroll')));
    expect(window.requestAnimationFrame).toHaveBeenCalledOnce();
    flushFrame();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
