import { describe, expect, it } from 'vitest'
// @ts-expect-error untyped operator script
import { photoKey, REJECT_TITLE, titleNames } from '../../../scripts/data-quality/backfill-place-photos.mjs'

describe('backfill-place-photos helpers', () => {
  it('one photo has one key across mirrors and thumb sizes', () => {
    const a = photoKey('https://upload.wikimedia.org/wikipedia/commons/thumb/4/41/Buenos_Aires_Barrio_Norte9.jpg/1280px-Buenos_Aires_Barrio_Norte9.jpg')
    const b = photoKey('https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/public/village-images/x.jpg', {
      thumbnail: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/41/Buenos_Aires_Barrio_Norte9.jpg/960px-Buenos_Aires_Barrio_Norte9.jpg',
    })
    expect(a).toBe('commons:buenos_aires_barrio_norte9.jpg')
    expect(b).toBe(a)
    expect(photoKey('https://img.queer.guide/city-images/abc.jpg', { source: 'pexels', source_id: '2577906' })).toBe('pexels:2577906')
  })

  it('a title must name the place as a whole word', () => {
    expect(titleNames('File:Pride Parade São Paulo 2019.jpg', 'São Paulo')).toBe(true)
    expect(titleNames('File:Pride Parade São Paulo 2019.jpg', 'Paulo Afonso')).toBe(false)
    expect(titleNames('File:Venice canal.jpg', 'Nice')).toBe(false)
  })

  it('maps, flags and coats of arms are refused', () => {
    expect(REJECT_TITLE.test('File:Locator map of Pelotas.png')).toBe(true)
    expect(REJECT_TITLE.test('File:Wappen Worms.jpg')).toBe(true)
    expect(REJECT_TITLE.test('File:Worms Dom 2014.jpg')).toBe(false)
    expect(REJECT_TITLE.test('File:Gay Village Manchester.jpg')).toBe(false)
    expect(REJECT_TITLE.test('File:Cosmopolitan street.jpg')).toBe(false)
    expect(REJECT_TITLE.test('File:Dominica from ISS.jpg')).toBe(true)
  })
})
