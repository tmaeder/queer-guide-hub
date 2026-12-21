import { describe, it, expect } from 'vitest';
import {
  avatarHasFace,
  avatarLabels,
  avatarVisibility,
  labelAvatarUrl,
  tagAvatarUrl,
} from '../avatarLabels';

const URL_ = 'https://img.queer.guide/avatars/a.webp';
const on = { adultContentEnabled: true, labelPrefs: {} };
const off = { adultContentEnabled: false, labelPrefs: {} };

describe('avatar labels in the URL', () => {
  it('round-trips and ignores unknown labels', () => {
    expect(avatarLabels(labelAvatarUrl(URL_, ['porn']))).toEqual(['porn']);
    expect(avatarLabels(`${URL_}#qg-labels=porn,bogus`)).toEqual(['porn']);
    expect(avatarLabels(URL_)).toEqual([]);
    expect(avatarLabels(null)).toEqual([]);
  });

  it('replaces an existing label and drops it when given none', () => {
    const labelled = labelAvatarUrl(URL_, ['porn']);
    expect(labelAvatarUrl(labelled, [])).toBe(URL_);
    expect(labelAvatarUrl(labelled, ['sexual'])).toBe(`${URL_}#qg-labels=sexual`);
  });
});

describe('face result in the URL', () => {
  it('records face found / not found next to the labels, and nothing when unknown', () => {
    const both = tagAvatarUrl(URL_, { labels: ['porn'], face: true });
    expect(both).toBe(`${URL_}#qg-labels=porn&qg-face=1`);
    expect(avatarLabels(both)).toEqual(['porn']);
    expect(avatarHasFace(both)).toBe(true);
    expect(avatarHasFace(tagAvatarUrl(URL_, { face: false }))).toBe(false);
    expect(tagAvatarUrl(URL_, { face: null })).toBe(URL_);
    expect(avatarHasFace(URL_)).toBeNull();
  });
});

describe('avatarVisibility', () => {
  it('shows unlabelled photos to everyone', () => {
    expect(avatarVisibility([], off)).toBe('show');
  });

  it('hides adult-labelled photos while adult content is off (signed-out visitors too)', () => {
    expect(avatarVisibility(['porn'], off)).toBe('hide');
  });

  it("blurs by default once adult content is on, and follows the viewer's choice", () => {
    expect(avatarVisibility(['porn'], on)).toBe('blur');
    expect(avatarVisibility(['porn'], { ...on, labelPrefs: { porn: 'ignore' } })).toBe('show');
    expect(avatarVisibility(['porn'], { ...on, labelPrefs: { porn: 'hide' } })).toBe('hide');
  });
});
