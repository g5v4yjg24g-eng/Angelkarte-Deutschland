import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoadingImage } from './LoadingImage';

describe('LoadingImage', () => {
  afterEach(() => vi.useRealTimers());

  it('zeigt Ring und Fisch, bis das Bild geladen ist, und blendet dann aus', () => {
    vi.useFakeTimers();
    const { container } = render(
      <div>
        <LoadingImage src="x.jpg" alt="" />
      </div>,
    );
    expect(container.querySelector('svg')).not.toBeNull();
    fireEvent.load(container.querySelector('img') as HTMLImageElement);
    act(() => void vi.advanceTimersByTime(400));
    expect(container.querySelector('svg')).toBeNull();
  });

  it('entfernt die Anzeige auch, wenn das Bild nicht lädt', () => {
    const { container } = render(
      <div>
        <LoadingImage src="x.jpg" alt="" />
      </div>,
    );
    fireEvent.error(container.querySelector('img') as HTMLImageElement);
    expect(container.querySelector('svg')).toBeNull();
  });
});
