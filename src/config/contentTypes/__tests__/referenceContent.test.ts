import { describe, expect, it } from 'vitest';
import { contentTypeRegistry } from '../index';
import { referenceContentTypes } from '../referenceContent';
import { getRouteMinRole } from '@/config/adminNavigation';
import { newsArticleFields } from '../news';
import { pageFields } from '../page';
import { zodFromFields } from '@/lib/cms/zodFromFields';

describe('reference content management', () => {
  it.each(Object.values(referenceContentTypes))(
    '$id is registered with writable fields and reachable groups',
    (config) => {
      expect(contentTypeRegistry[config.id]).toBe(config);
      expect(config.writeCreatedBy).toBe(false);
      expect(config.fields.find((field) => field.name === config.titleField)?.readOnly).not.toBe(
        true,
      );
      for (const field of config.fields) expect(config.fieldGroupOrder).toContain(field.group);
      expect(new Set(config.fields.map((field) => field.name)).size).toBe(config.fields.length);
    },
  );

  it.each(Object.keys(referenceContentTypes))('%s requires the database write role', (id) => {
    expect(getRouteMinRole(`/admin/content/${id}`)).toBe(
      id.startsWith('competition_') ? 'moderator' : 'admin',
    );
  });

  it('exposes playback fields and structured page content as writable fields', () => {
    for (const name of ['audio_url', 'duration_seconds']) {
      const field = newsArticleFields.find((field) => field.name === name);
      expect(field).toBeDefined();
      expect(field?.readOnly || field?.virtual).toBeFalsy();
    }
    expect(pageFields.find((field) => field.name === 'body_html')?.type).toBe('richtext');
    expect(pageFields.filter((field) => field.name === 'body_html')).toHaveLength(1);
    expect(pageFields.find((field) => field.name === 'body_json')?.type).toBe('json');
  });

  it('requires competition parents and positive episode numbers', () => {
    const config = referenceContentTypes.competition_episodes;
    const schema = zodFromFields(config);
    expect(schema.safeParse({ episode_number: 1 }).success).toBe(false);
    expect(schema.safeParse({ edition_id: 'a', episode_number: 0 }).success).toBe(false);
    expect(schema.safeParse({ edition_id: 'a', episode_number: 1 }).success).toBe(true);
  });
});
