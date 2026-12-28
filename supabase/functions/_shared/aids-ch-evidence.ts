// Access to HIV/STI tests at Swiss centres, one entry per site.
//
// The registry (aids.ch) lists `anonymous` and `without_appointment` as
// `serviceChannels`: how a centre can be reached for COUNSELLING. It says nothing
// about tests. Freiburg lists `without_appointment` while its own page says tests
// are "sur rendez-vous uniquement"; Triaplus counsels anonymously and tests nobody.
// So a claim about tests needs a sentence from the centre's own website, quoted here
// word for word, for that site. No sentence, no claim.
//
// `counsellingByAppointment` is the other half: where the centre's website contradicts
// the registry's `without_appointment`, the website wins.
//
// Not listed on purpose: centres whose page gives the answer for one group or one case
// only (walk-in at Checkpoint Zürich is for HIV emergencies, at Aids-Hilfe beider Basel
// for sex workers), or whose page says "consultations" where tests are not named
// (Checkpoint Genève), or could not be read (Neuchâtel, La Chaux-de-Fonds).
//
// Every import looks the quotes up again (`changedQuotes`). A quote that is gone takes
// its claim about tests with it until someone reads the page and updates this file.

export interface Quote {
  url: string
  quote: string
}

export interface AccessEvidence {
  testingAnonymous?: Quote
  testingWalkIn?: Quote
  testingByAppointment?: Quote
  counsellingByAppointment?: Quote
}

/** The day a person last read the pages below. */
export const EVIDENCE_READ_ON = '2026-12-28'

const EVIDENCE: Array<AccessEvidence & { ids: number[] }> = [
  {
    ids: [19],
    counsellingByAppointment: {
      url: 'https://www.sundx.ch/ueber-sx/kontakt/',
      quote: 'ist für eine persönliche Beratung eine Voranmeldung erforderlich',
    },
    testingAnonymous: {
      url: 'https://www.sundx.ch/',
      quote: 'Der Test kann anonym erfolgen.',
    },
    testingByAppointment: {
      url: 'https://www.sundx.ch/ueber-sx/kontakt/',
      quote: 'Für einen HIV-Schnelltest oder einen gesamten STI-Check ist eine Voranmeldung erforderlich',
    },
  },
  {
    ids: [21],
    testingAnonymous: {
      url: 'https://ahgr.ch/',
      quote: 'Lass dich kostengünstig und anonym auf HIV und andere sexuell übertragbare Infektionen testen.',
    },
  },
  {
    ids: [22],
    testingAnonymous: {
      url: 'https://www.ahsga.ch/testing/',
      quote: 'kannst du dich anonym und ohne Voranmeldung bei uns auf der Fachstelle testen lassen',
    },
    testingWalkIn: {
      url: 'https://www.ahsga.ch/testing/',
      quote: 'kannst du dich anonym und ohne Voranmeldung bei uns auf der Fachstelle testen lassen',
    },
  },
  {
    ids: [28],
    testingAnonymous: {
      url: 'https://www.centre-hospitalier-bienne.ch/offre-medicale/prestations/infections-sexuellement-transmissibles',
      quote: 'vous avez la possibilité de vous faire tester de manière anonyme',
    },
  },
  {
    ids: [29],
    testingAnonymous: {
      url: 'https://www.ahbe.ch/de/test.html',
      quote: 'In unserer Geschäftsstelle bieten wir anonyme Tests für HIV und andere sexuell übertragbare Infektionen an.',
    },
  },
  {
    ids: [30],
    counsellingByAppointment: {
      url: 'https://www.swissmedical.net/fr/centres-medicaux/medicentre-tavannes/prestations/centre-de-sante-sexuelle',
      quote: 'Consultations sur rendez-vous, à convenir par téléphone.',
    },
  },
  {
    ids: [35],
    counsellingByAppointment: {
      url: 'https://www.fr.ch/dsas/smc/cfss',
      quote: 'À Fribourg sur rendez-vous du lundi au jeudi.',
    },
    testingByAppointment: {
      url: 'https://www.fr.ch/dsas/smc/cfss/prestations-de-conseil-en-sante-sexuelle',
      quote: 'Tests de dépistage VIH/SIDA, sur rendez-vous uniquement',
    },
  },
  {
    ids: [37],
    testingAnonymous: {
      url: 'https://www.sipe-vs.ch/fr/prestations/depistage-ist-vih-58/',
      quote: 'Les tests sont réalisés de manière anonyme',
    },
    testingWalkIn: {
      url: 'https://www.sipe-vs.ch/fr/sipe/nos-centres-373/',
      quote: '1870 Monthey 1er étage Santé sexuelle (dont dépistage VIH·IST, contraception d’urgence) : du lundi au vendredi de 14h à 18h. Les consultations sans rendez-vous sont possibles',
    },
  },
  {
    ids: [38],
    testingAnonymous: {
      url: 'https://www.sipe-vs.ch/fr/prestations/depistage-ist-vih-58/',
      quote: 'Les tests sont réalisés de manière anonyme',
    },
    testingWalkIn: {
      url: 'https://www.sipe-vs.ch/fr/sipe/nos-centres-373/',
      quote: '1920 Martigny 1er étage. Santé sexuelle (dont dépistage VIH·IST, contraception d’urgence) : du lundi au vendredi de 14h à 18h Les consultations sans rendez-vous sont possibles',
    },
  },
  {
    ids: [39],
    testingAnonymous: {
      url: 'https://www.sipe-vs.ch/fr/prestations/depistage-ist-vih-58/',
      quote: 'Les tests sont réalisés de manière anonyme',
    },
    testingWalkIn: {
      url: 'https://www.sipe-vs.ch/fr/sipe/nos-centres-373/',
      quote: 'Santé sexuelle (dont dépistage VIH·IST, contraception d’urgence) : du lundi au vendredi de 13h à 18h (le matin exclusivement sur rendez-vous. Les consultations sans rendez-vous sont possibles',
    },
  },
  {
    ids: [40],
    testingAnonymous: {
      url: 'https://www.sipe-vs.ch/fr/prestations/depistage-ist-vih-58/',
      quote: 'Les tests sont réalisés de manière anonyme',
    },
  },
  {
    ids: [41],
    testingAnonymous: {
      url: 'https://www.sipe-vs.ch/de/leistungen/sti-hiv-tests-59/',
      quote: 'Die Tests werden anonym durchgeführt',
    },
  },
  {
    ids: [45],
    testingAnonymous: {
      url: 'https://infektiologie.insel.ch/de/unser-angebot/anonyme-teststelle-hiv-und-sti',
      quote: 'Melden Sie sich hierfür online für einen Termin in der anonymen HIV- und STI-Teststelle an.',
    },
    testingByAppointment: {
      url: 'https://infektiologie.insel.ch/de/unser-angebot/anonyme-teststelle-hiv-und-sti',
      quote: 'Melden Sie sich hierfür online für einen Termin in der anonymen HIV- und STI-Teststelle an.',
    },
  },
  {
    ids: [48, 49, 50, 52, 53, 54, 131, 132],
    counsellingByAppointment: {
      url: 'https://www.profa.ch/sante-sexuelle/faq',
      quote: 'Oui, les consultations se font sur rendez-vous.',
    },
    testingByAppointment: {
      url: 'https://www.profa.ch/sante-sexuelle/faq',
      quote: 'Il faut prendre rendez-vous dans les deux cas',
    },
  },
  {
    ids: [55],
    counsellingByAppointment: {
      url: 'https://www.profa.ch/checkpoint',
      quote: 'Consultations (sur rendez-vous uniquement)',
    },
    testingAnonymous: {
      url: 'https://www.profa.ch/vih-ist',
      quote: 'Le Checkpoint propose des consultations d’information, de conseil et de dépistage anonymes du VIH et des IST.',
    },
    testingByAppointment: {
      url: 'https://www.profa.ch/checkpoint',
      quote: 'Consultations (sur rendez-vous uniquement)',
    },
  },
  {
    ids: [62],
    testingAnonymous: {
      url: 'https://www.cpzh.ch/testing/',
      quote: 'Alle Tests können auch anonym durchgeführt werden.',
    },
  },
  {
    ids: [81],
    testingAnonymous: {
      url: 'https://tremplin.ch/fr/prestations/promotion-de-la-sante-sexuelle',
      quote: 'Nous offrons la possibilité de faire des tests de manière anonyme et confidentielle',
    },
  },
  {
    ids: [90],
    testingAnonymous: {
      url: 'https://zonaprotetta.ch/index.php/offerta-di-test-rapidi-e-anonimi-hiv-e-sifilide',
      quote: 'offre uno screening volontario, anonimo e a costo agevolato',
    },
    testingByAppointment: {
      url: 'https://zonaprotetta.ch/index.php/offerta-di-test-rapidi-e-anonimi-hiv-e-sifilide',
      quote: 'Screening completo per HIV, sifilide, clamidia e gonorrea: su appuntamento',
    },
  },
  {
    ids: [97],
    testingByAppointment: {
      url: 'https://perspektive-tg.ch/angebot/teststelle/?gr=1',
      quote: 'Tests finden nach Voranmeldung statt.',
    },
  },
  {
    ids: [98],
    counsellingByAppointment: {
      url: 'https://seges.ch/',
      quote: 'Termine nur nach Voranmeldung – wir können keine Walk-in-Termine anbieten.',
    },
    testingByAppointment: {
      url: 'https://seges.ch/',
      quote: 'Termine nur nach Voranmeldung – wir können keine Walk-in-Termine anbieten.',
    },
  },
  {
    ids: [100],
    counsellingByAppointment: {
      url: 'https://www.sipe-vs.ch/fr/sipe/nos-centres-373/',
      quote: 'Antenne sida : Consultation sur rendez-vous',
    },
  },
  {
    ids: [101],
    testingAnonymous: {
      url: 'https://www.unisante.ch/fr/consultations-medicales/consultations/consultation-vih-ist-anonyme-vista',
      quote: 'La consultation peut être anonyme.',
    },
    testingByAppointment: {
      url: 'https://www.unisante.ch/fr/consultations-medicales/consultations/consultation-vih-ist-anonyme-vista',
      quote: 'uniquement sur rendez-vous',
    },
  },
  {
    ids: [110],
    counsellingByAppointment: {
      url: 'https://www.fr.ch/dsas/smc/cfss',
      quote: 'À Bulle sur rendez-vous le lundi et le jeudi après-midi.',
    },
    testingByAppointment: {
      url: 'https://www.fr.ch/dsas/smc/cfss/prestations-de-conseil-en-sante-sexuelle',
      quote: 'Tests de dépistage VIH/SIDA, sur rendez-vous uniquement',
    },
  },
  {
    ids: [112],
    testingAnonymous: {
      url: 'https://www.h-och.ch/infektiologie-infektionspraevention-reisemedizin/leistungsangebot/sprechstunde-fuer-sexuell-uebertragbare-infektionen-sti/',
      quote: 'Möchten Sie sich anonym auf HIV oder andere sexuell übertragbare Infektionen',
    },
    testingWalkIn: {
      url: 'https://www.h-och.ch/infektiologie-infektionspraevention-reisemedizin/leistungsangebot/sprechstunde-fuer-sexuell-uebertragbare-infektionen-sti/',
      quote: 'offene Sprechstunde ohne Voranmeldung',
    },
  },
  {
    ids: [114],
    testingAnonymous: {
      url: 'https://www.ksw.ch/fachabteilungen/infektiologie-spitalhygiene/wie-wir-behandeln/sexuell-uebertragbare-infektionen/',
      quote: 'Die Sprechstunde ist anonym.',
    },
    testingByAppointment: {
      url: 'https://www.ksw.ch/fachabteilungen/infektiologie-spitalhygiene/wie-wir-behandeln/sexuell-uebertragbare-infektionen/',
      quote: 'Termine vereinbaren wir nur nach telefonischer Anmeldung.',
    },
  },
  {
    ids: [118],
    testingAnonymous: {
      url: 'https://ahbb.ch/',
      quote: 'Wir bieten anonyme HIV- und STI-Tests',
    },
  },
  {
    ids: [122],
    counsellingByAppointment: {
      url: 'https://www.hug.ch/sante-sexuelle-planning-familial/infos-pratiques',
      quote: 'Les consultations se font sur rendez-vous',
    },
  },
  {
    ids: [123],
    testingByAppointment: {
      url: 'https://groupesantegeneve.ch/medical/',
      quote: 'Au Groupe santé Genève : Sur rendez-vous',
    },
  },
  {
    ids: [127],
    testingWalkIn: {
      url: 'https://mycheckpoint.ch/de/standorte/basel/',
      quote: 'ohne dass Du vorab einen Termin vereinbaren musst',
    },
  },
  {
    ids: [129],
    testingByAppointment: {
      url: 'https://mycheckpoint.ch/de/standorte/bern/',
      quote: 'Bitte online einen Termin für einen HIV/STI-Check',
    },
  },
  {
    ids: [154],
    counsellingByAppointment: {
      url: 'https://www.sundx.ch/ueber-sx/kontakt/',
      quote: 'ist für eine persönliche Beratung eine Voranmeldung erforderlich',
    },
    testingAnonymous: {
      url: 'https://www.sundx.ch/dienstleistungen/unser-testangebot/checkpoint-luzern/',
      quote: 'Der Test kann anonym erfolgen.',
    },
    testingByAppointment: {
      url: 'https://www.sundx.ch/ueber-sx/kontakt/',
      quote: 'Für einen HIV-Schnelltest oder einen gesamten STI-Check ist eine Voranmeldung erforderlich',
    },
  },
  {
    ids: [155],
    testingAnonymous: {
      url: 'https://www.vjps.ch/sexuelle-gesundheit/',
      quote: 'anonym auf HIV und andere sexuell übertragbare Infektionen testen lassen – mit oder ohne Termin',
    },
    testingWalkIn: {
      url: 'https://www.vjps.ch/sexuelle-gesundheit/',
      quote: 'anonym auf HIV und andere sexuell übertragbare Infektionen testen lassen – mit oder ohne Termin',
    },
  },
  {
    ids: [160],
    testingByAppointment: {
      url: 'https://www.profa.ch/l-check',
      quote: 'Le L-Check vous reçoit sur rendez-vous',
    },
  },
  {
    ids: [161],
    testingAnonymous: {
      url: 'https://test-in.ch/',
      quote: 'Bei uns kannst du dich einfach und anonym auf HIV',
    },
    testingWalkIn: {
      url: 'https://test-in.ch/',
      quote: 'Komm spontan vorbei oder buche dir einen Termin.',
    },
  },
  {
    ids: [162],
    counsellingByAppointment: {
      url: 'https://spiz.ch/testen-und-beraten/ablauf/',
      quote: 'Du buchst online einen verbindlichen Termin.',
    },
    testingAnonymous: {
      url: 'https://spiz.ch/testen-und-beraten/ablauf/',
      quote: 'Alles ist anonym. Alle Tests sind kostenlos für dich.',
    },
    testingByAppointment: {
      url: 'https://spiz.ch/testen-und-beraten/ablauf/',
      quote: 'Du buchst online einen verbindlichen Termin.',
    },
  },
  {
    ids: [163],
    testingAnonymous: {
      url: 'https://www.eoc.ch/specialita/medicina-interna/infettivologia.html',
      quote: 'eseguire screening anonimi delle MST',
    },
  },
  {
    ids: [166],
    testingAnonymous: {
      url: 'https://www.solidara.ch/isla-victoria/',
      quote: 'freiwillig und anonym auf die wichtigsten sexuell übertragbaren Infektionen (STI) testen lassen',
    },
  },
  {
    ids: [168],
    testingAnonymous: {
      url: 'https://www.kantonsspitalbaden.ch/kompetenzbereiche/infektiologie-infektionspraevention',
      quote: 'Auch anonyme Testungen sind nach vorheriger Terminvereinbarung möglich.',
    },
    testingByAppointment: {
      url: 'https://www.kantonsspitalbaden.ch/kompetenzbereiche/infektiologie-infektionspraevention',
      quote: 'Auch anonyme Testungen sind nach vorheriger Terminvereinbarung möglich.',
    },
  },
  {
    ids: [170],
    testingAnonymous: {
      url: 'https://www.unispital-basel.ch/infektiologie/angebot',
      quote: 'Der anonyme HIV-Test ermöglicht die Untersuchung auf eine HIV-Infektion ohne Angaben der Personalien.',
    },
    testingByAppointment: {
      url: 'https://www.unispital-basel.ch/infektiologie/angebot',
      quote: 'Telefonische Anmeldung erforderlich unter +41 61 265 50 05',
    },
  },
  {
    ids: [192],
    testingAnonymous: {
      url: 'https://www.spitalthun.ch/infektiologie',
      quote: 'Sie wählen, ob dies anonym (ohne Angaben von Personalien',
    },
  },
  {
    ids: [288],
    testingAnonymous: {
      url: 'https://reisemedizin.uzh.ch/de/sti-tests',
      quote: 'anonyme Testung gewünscht oder Fragen? Melden Sie sich gerne telefonisch.',
    },
  },
  {
    ids: [1053, 1401],
    testingByAppointment: {
      url: 'https://www.sssj.ch/',
      quote: 'Prenez un rendez-vous en appelant le secrétariat',
    },
  },
  {
    ids: [6283],
    counsellingByAppointment: {
      url: 'https://www.fr.ch/de/gsd/kaa/ffsg',
      quote: 'in Düdingen: nach Vereinbarung am Montag Nachmittag.',
    },
    testingByAppointment: {
      url: 'https://www.fr.ch/de/gsd/kaa/ffsg/beratung-zu-sexueller-gesundheit',
      quote: 'HIV/AIDS-Test, nur nach Terminvereinbarung',
    },
  },
]

const BY_ID = new Map<number, AccessEvidence>(
  EVIDENCE.flatMap(({ ids, ...evidence }) => ids.map((id) => [id, evidence] as const)),
)

export function accessEvidence(id: number): AccessEvidence {
  return BY_ID.get(id) ?? {}
}

export const quoteKey = (q: Quote): string => `${q.url}\n${q.quote}`

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }
const LETTERS: Record<string, string> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  uml: '\u0308',
  cedil: '\u0327',
}
const NAMED: Record<string, string> = { szlig: 'ß', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', middot: '·', shy: '' }

/** Page text without markup and without any whitespace, so line breaks and inline tags do not matter. */
export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => {
      if (name in ENTITIES) return ENTITIES[name]
      if (name in NAMED) return NAMED[name]
      const accent = LETTERS[name.slice(1)]
      return accent ? (name[0] + accent).normalize('NFC') : whole
    })
    .normalize('NFC')
    .replace(/[\s\u00ad\u200b]+/g, '')
}

/** Below this a 200 is a bot check or an empty shell, which says nothing about the centre. */
const MIN_PAGE_TEXT = 800

/**
 * Quotes that are no longer on their page. A page that does not answer, or answers with
 * a bot check, proves nothing and is not reported as changed.
 */
export async function changedQuotes(
  fetchPage: (url: string) => Promise<string | null>,
  ids: Iterable<number> = BY_ID.keys(),
): Promise<{ changed: Set<string>; unread: string[] }> {
  const byUrl = new Map<string, Set<string>>()
  for (const id of ids) {
    for (const q of Object.values(accessEvidence(id)) as Quote[]) {
      byUrl.set(q.url, (byUrl.get(q.url) ?? new Set()).add(q.quote))
    }
  }
  const changed = new Set<string>()
  const unread: string[] = []
  await Promise.all(
    [...byUrl].map(async ([url, quotes]) => {
      const html = await fetchPage(url).catch(() => null)
      const text = html === null ? '' : pageText(html)
      if (text.length < MIN_PAGE_TEXT) {
        unread.push(url)
        return
      }
      for (const quote of quotes) {
        if (!text.includes(pageText(quote))) changed.add(quoteKey({ url, quote }))
      }
    }),
  )
  return { changed, unread: unread.sort() }
}
