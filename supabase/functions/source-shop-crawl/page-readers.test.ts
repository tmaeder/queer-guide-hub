import { readBookFacts, readProductCodes, readStaticSchema } from './crawl-support.ts'
import { READERS, readAvailability, type Extracted } from './page-readers.ts'

// Shortened copies of real salzgeber.shop product pages. Their
// itemprop="description" is empty; the text is in the description tab.
const read = (name: string) => {
  const html = Deno.readTextFileSync(new URL(`./fixtures/${name}.html`, import.meta.url))
  const product = READERS.microdata(readStaticSchema(html) as unknown as Extracted, 'https://salzgeber.shop/x.html')
  if (!product) throw new Error(`no product read from ${name}`)
  return product
}
const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`)
}

const books = {
  'anders-als-die-andern': {
    title: 'Anders als die Andern', price: 20, sku: '217-349', isbn: '9783939542490', author: 'Bill Forster',
    facts: { publisher: 'Männerschwarm Verlag', book_format: 'Paperback', book_language: 'de' },
  },
  'der-homosexuelle-mann': {
    title: 'Der homosexuelle Mann ...', price: 12, sku: '217-135', isbn: '9783935596350', author: 'Elmar Kraushaar',
    facts: { publisher: 'Männerschwarm Verlag', book_format: 'Paperback', book_language: 'de' },
  },
  'ich-bin-doch-schwul': {
    title: 'Ich bin doch schwul und will es bleiben', price: 9.99, sku: 'Ebook', isbn: '9783863000158', author: 'Michael Bochow',
    facts: { publisher: 'Männerschwarm Verlag', book_format: 'Ebook', book_language: 'de' },
  },
}

for (const [page, want] of Object.entries(books)) {
  Deno.test(`${page}: description, author, codes and book facts come from the page`, () => {
    const got = read(page)
    equal([got.name, got.price, got.sku, got.isbn, got.author], [want.title, want.price, want.sku, want.isbn, want.author])
    equal(readBookFacts(got.sheet), want.facts)
    if (got.description.length < 80) throw new Error(`description too short: ${got.description}`)
    if (/[<>]|&\w+;/.test(got.description)) throw new Error('markup left in the description')
  })
}

Deno.test('paragraphs stay apart and image-only paragraphs disappear', () => {
  const { description } = read('der-homosexuelle-mann')
  const paragraphs = description.split('\n\n')
  equal(paragraphs.length, 3)
  equal(paragraphs[2], 'Elmar Kraushaar, Jahrgang 1950, Journalist und Autor, lebt in Berlin.')
})

Deno.test('a film keeps its text without Word remnants and gets no book facts or author', () => {
  const film = read('film')
  equal([film.sku, film.isbn, film.author, film.sheet?.director], ['D653', null, null, 'Malou Reymann'])
  equal(readBookFacts(film.sheet), {})
  if (/mso|OfficeDocument|\n{3}/i.test(film.description)) throw new Error(film.description)
  if (!film.description.startsWith('Die 11-jährige Emma')) throw new Error(film.description)
})

const sheet = (rows: string) => readStaticSchema(
  `<section class="product-features"><dl class="data-sheet">${rows}</dl></section>`).sheet!
const row = (k: string, v: string) => `<dt class="name">${k}</dt><dd class="value">${v}</dd>`

Deno.test('several editors, two languages and unknown formats are not guessed at', () => {
  const s = sheet(row('Herausgeber', 'Mielchen, Stefan;Stehling, Klaus (Hg.)') + row('Produktsprache', 'Deutsch / Englisch') +
    row('Produktform', 'Kalender') + row('Verweis Autor', '775'))
  equal([s.editor, s.author, s.book_language, s.book_format], ['Stefan Mielchen, Klaus Stehling', null, null, null])
  equal(sheet(row('Produktform', 'Klappenbroschur')).book_format, 'Paperback')
  equal(sheet(row('Produktform', 'E-Book (ePub)')).book_format, 'Ebook')
})

Deno.test('an article number is never published as an ISBN', () => {
  equal(readProductCodes('217-135'), { sku: '217-135', isbn: null })
  equal(readProductCodes('217-135', '978-3-935596-35-0'), { sku: '217-135', isbn: '9783935596350' })
  equal(readProductCodes('9783935596350'), { sku: '9783935596350', isbn: '9783935596350' })
  equal(readProductCodes(null, '978-3-935596-35-1'), { sku: null, isbn: null })
})

Deno.test('pages without a description tab or data sheet read as before', () => {
  const ex = readStaticSchema('<div itemscope itemtype="https://schema.org/Product"><b itemprop="name">N</b><p itemprop="description">D</p></div>')
  equal('sheet' in ex, false)
  equal(READERS.microdata(ex as unknown as Extracted, 'https://a.example/')?.description, 'D')
})

Deno.test('a PreOrder page is orderable, not sold out', () => {
  for (const page of ['film', 'anders-als-die-andern']) {
    const p = read(page)
    equal(p.availability, 'preorder')
    equal(p.inStock, null)
  }
})

Deno.test('schema.org availability maps to its own state', () => {
  equal(readAvailability('https://schema.org/PreOrder'), 'preorder')
  equal(readAvailability('https://schema.org/BackOrder'), 'backorder')
  equal(readAvailability('https://schema.org/OutOfStock'), 'out_of_stock')
  equal(readAvailability('https://schema.org/SoldOut'), 'out_of_stock')
  equal(readAvailability('https://schema.org/Discontinued'), 'discontinued')
  equal(readAvailability('https://schema.org/InStock'), 'in_stock')
  equal(readAvailability('something else'), null)
  equal(readAvailability(undefined), null)
})
