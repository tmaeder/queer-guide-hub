/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AudioPlayerProvider } from '../useAudioPlayer';
import { useAudioPlayer } from '../audioPlayerContext';

const barLoaded = vi.hoisted(() => vi.fn());
vi.mock('@/components/audio/AudioMiniBar', async () => {
  barLoaded();
  const { useAudioPlayer } = await import('@/hooks/audioPlayerContext');
  return {
    default: function MiniBar() {
      const player = useAudioPlayer();
      return (
        <aside aria-label="Podcast player">
          <span>{player.current?.title}</span>
          <button onClick={player.stop}>Close player</button>
        </aside>
      );
    },
  };
});

const track = {
  id: 'episode-1',
  title: 'Test episode',
  audioUrl: 'https://example.com/episode.mp3',
};
function Page({ name }: { name: string }) {
  const player = useAudioPlayer();
  return (
    <>
      <h1>{name}</h1>
      <button onClick={() => player.play(track)}>Play episode</button>
      <output aria-label="Playback position">{player.position}</output>
    </>
  );
}

afterEach(() => vi.restoreAllMocks());

it('starts audio synchronously, defers its view, and preserves playback across page changes', async () => {
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    fireEvent.play(this);
    return Promise.resolve();
  });
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    fireEvent.pause(this);
  });
  const view = render(
    <AudioPlayerProvider>
      <Page name="First page" />
    </AudioPlayerProvider>,
  );
  const audio = view.container.querySelector('audio')!;
  expect(audio).toBeInTheDocument();
  expect(barLoaded).not.toHaveBeenCalled();
  expect(screen.queryByRole('complementary', { name: 'Podcast player' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Play episode' }));
  // play() runs within the click, preserving the browser's user-activation window.
  expect(play).toHaveBeenCalledOnce();
  expect(screen.getByRole('heading', { name: 'First page' })).toBeVisible();
  expect(await screen.findByRole('complementary', { name: 'Podcast player' })).toHaveTextContent(
    'Test episode',
  );
  expect(barLoaded).toHaveBeenCalledOnce();
  audio.currentTime = 42;
  fireEvent.timeUpdate(audio);
  expect(screen.getByLabelText('Playback position')).toHaveTextContent('42');

  view.rerender(
    <AudioPlayerProvider>
      <Page name="Second page" />
    </AudioPlayerProvider>,
  );
  expect(view.container.querySelector('audio')).toBe(audio);
  expect(screen.getByLabelText('Playback position')).toHaveTextContent('42');
  expect(play).toHaveBeenCalledOnce();
  expect(screen.getByRole('complementary', { name: 'Podcast player' })).toHaveTextContent(
    'Test episode',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
  expect(pause).toHaveBeenCalledOnce();
  expect(audio).not.toHaveAttribute('src');
  expect(screen.queryByRole('complementary', { name: 'Podcast player' })).not.toBeInTheDocument();
  expect(view.container.querySelectorAll('audio')).toHaveLength(1);
});
