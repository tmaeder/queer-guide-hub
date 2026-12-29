// scan-event-date — keep only the parts of a scanned date that are printed, and
// say which parts have to be asked for.
//
// Flyers often print "Fr 15. Januar, 22 Uhr" with no year. The structuring
// prompt used to say "use current year if year not specified" without ever
// telling the model today's date, so it filled in a year from its training data
// (2024). A prompt alone cannot prevent that, so every year, day and time the
// model returns is checked here against the scanned text; what is not printed
// is dropped and turned into a question for the submitter.
//
// Pure (no Deno/network, no imports): the results screen imports it too.

export type MissingDatePart = 'date' | 'year' | 'time'

export interface DateQuestion {
  /** 'date' = no usable day and month; 'year' = day and month but no year. */
  missing: MissingDatePart[]
  /** MM-DD as printed; null when `missing` has 'date'. */
  month_day: string | null
  /** HH:MM as printed, or null. */
  time: string | null
  /** The printed end, waiting for the start's year. */
  end: { month_day: string; time: string | null } | null
  /** The next dates this day and month fall on, YYYY-MM-DD, soonest first. */
  occurrences: string[]
  /** Printed weekday, 0 = Sunday, or null. */
  weekday: number | null
}

export interface ResolvedScanDate {
  start: string | null
  end: string | null
  question: DateQuestion | null
}

interface Parts {
  year: string | null
  monthDay: string
  time: string | null
}

const DAY_MS = 86_400_000
const PARTS_RE =
  /^(?:(\d{4}|[xXyY?_]{4}|-)-)?(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/

function parseParts(v: unknown): Parts | null {
  if (typeof v !== 'string') return null
  const m = PARTS_RE.exec(v.trim())
  if (!m) return null
  const [mo, d] = [Number(m[2]), Number(m[3])]
  // 2028 is a leap year, so 29 February counts as a real day here.
  if (!isRealDate(2028, mo, d)) return null
  const hasTime = m[4] !== undefined && /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(`${m[4]}:${m[5]}`)
  return {
    year: m[1] && /^\d{4}$/.test(m[1]) ? m[1] : null,
    monthDay: `${m[2]}-${m[3]}`,
    time: hasTime ? `${m[4]}:${m[5]}` : null,
  }
}

function isRealDate(y: number, mo: number, d: number): boolean {
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

/** Weekday of YYYY-MM-DD, 0 = Sunday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

/** True when `year` is written in `text`, as 2027 or in a date like 15.01.27. */
function yearInText(text: string, year: string): boolean {
  // "© 2024" and "since 1999" date the page or the organiser, not the event.
  const t = text.replace(
    /(?:©|\(c\)|copyright|since|seit|est\.?|gegr[üu]ndet|depuis|desde|dal)\s*\d{4}(?:\s*[-–]\s*\d{4})?/gi,
    ' ',
  )
  if (new RegExp(`(?<!\\d)${year}(?!\\d)`).test(t)) return true
  const yy = year.slice(2)
  // Not "15.01.22:00" and not "15.01.22 Uhr": there the 22 is a time.
  return new RegExp(`\\d{1,2}[./-]\\d{1,2}[./-]['’]?${yy}(?![\\d:h])(?!\\s*(?:uhr|h\\b))`, 'i').test(t)
}

const MONTH_NAME_RE =
  /(?<!\p{L})(?:jan|feb|f[ée]v|m[äa]r|apr|avr|abr|ma[iy]|jun|juin|jul|juil|aug|ao[uû]|ago|sep|set|okt|oct|ott|out|nov|de[czs]|déc|gen|ene|giu|lug|dic)/iu

function dayPrinted(day: number, dateText: string, source: string): boolean {
  const re = new RegExp(`(?<!\\d)0?${day}(?!\\d)`)
  if (re.test(dateText)) return true
  // "January 2027" names a month and no day, so the model made the day up.
  if (MONTH_NAME_RE.test(dateText)) return false
  return re.test(source)
}

const CLOCK_RE =
  /\d{1,2}:\d{2}|\d{1,2}(?:\.\d{2})?\s*(?:uhr|hrs?\b|h\b|heures|ore\b|horas|o['’]clock|[ap]\.?m\b)|\d{1,2}h\d{2}|\d{1,2}\s*[時시点]|noon|midnight|mitternacht|minuit|mezzanotte|medianoche/i
const MIDNIGHT_RE = /(?<!\d)(?:0?0|24)(?:[:.h]00|\s*(?:uhr|h\b))|12\s*a\.?m\b|midnight|mitternacht|minuit|mezzanotte|medianoche/i

function timePrinted(time: string, text: string): boolean {
  // Models write T00:00 when they found no time.
  if (time === '00:00') return MIDNIGHT_RE.test(text)
  return CLOCK_RE.test(text)
}

const WEEKDAYS: Array<[number, string, string]> = [
  // [day, full names, abbreviations that count only right before a number]
  [0, 'sunday|sonntag|dimanche|domingo|domenica|zondag', 'sun|so|dim|zo'],
  [1, 'monday|montag|lundi|lunes|luned[ìi]|maandag|segunda', 'mon|mo|lun|ma'],
  [2, 'tuesday|dienstag|mardi|martes|marted[ìi]|dinsdag|ter[çc]a', 'tue|tues|di'],
  [3, 'wednesday|mittwoch|mercredi|mi[ée]rcoles|mercoled[ìi]|woensdag|quarta', 'wed|mi|mer|wo'],
  [4, 'thursday|donnerstag|jeudi|jueves|gioved[ìi]|donderdag|quinta', 'thu|thur|thurs|do|jeu|jue|gio'],
  [5, 'friday|freitag|vendredi|viernes|venerd[ìi]|vrijdag|sexta', 'fri|fr|ven|vie|vr'],
  [6, 'saturday|samstag|sonnabend|samedi|s[áa]bado|sabato|zaterdag', 'sat|sa|sam|s[áa]b|za'],
]

/** The one weekday named in `dateText`; null when none or several are named. */
export function printedWeekday(dateText: string): number | null {
  const found = WEEKDAYS.filter(([, full, abbr]) =>
    new RegExp(`(?<!\\p{L})(?:(?:${full})(?!\\p{L})|(?:${abbr})[.,\\s]+(?=\\d))`, 'iu').test(dateText),
  )
  return found.length === 1 ? found[0][0] : null
}

/** The next `count` dates `monthDay` falls on. Yesterday still counts as next. */
export function nextOccurrences(monthDay: string, now: Date, count = 2): string[] {
  const floor = new Date(now.getTime() - DAY_MS).toISOString().slice(0, 10)
  const [mo, d] = monthDay.split('-').map(Number)
  const out: string[] = []
  for (let y = now.getUTCFullYear() - 1; out.length < count && y < now.getUTCFullYear() + 12; y++) {
    const date = `${y}-${monthDay}`
    if (isRealDate(y, mo, d) && date >= floor) out.push(date)
  }
  return out
}

const joinTime = (date: string, time: string | null) => (time ? `${date}T${time}` : date)

/** Start and end once the start's date is known. An end earlier in the year rolls over. */
export function applyDate(q: DateQuestion, date: string): { start: string; end: string | null } {
  const start = joinTime(date, q.time)
  if (!q.end) return { start, end: null }
  const y = Number(date.slice(0, 4))
  const endYear = q.end.month_day < date.slice(5) ? y + 1 : y
  const [mo, d] = q.end.month_day.split('-').map(Number)
  if (!isRealDate(endYear, mo, d)) return { start, end: null }
  return { start, end: joinTime(`${endYear}-${q.end.month_day}`, q.end.time) }
}

export function resolveScannedDate(input: {
  start: unknown
  end: unknown
  dateText: unknown
  /** Everything read off the flyer or page. */
  source: string
  now: Date
}): ResolvedScanDate {
  const dateText = typeof input.dateText === 'string' ? input.dateText : ''
  const source = input.source
  const weekday = printedWeekday(dateText)
  const start = parseParts(input.start)

  if (!start || !dayPrinted(Number(start.monthDay.slice(3)), dateText, source)) {
    return {
      start: null,
      end: null,
      question: { missing: ['date', 'time'], month_day: null, time: null, end: null, occurrences: [], weekday },
    }
  }

  const time = start.time && timePrinted(start.time, `${dateText}\n${source}`) ? start.time : null
  const endParts = parseParts(input.end)
  const end = endParts
    ? { month_day: endParts.monthDay, time: endParts.time && timePrinted(endParts.time, `${dateText}\n${source}`) ? endParts.time : null }
    : null
  // A multi-day festival is complete without an opening time.
  const multiDay = !!end && end.month_day !== start.monthDay
  const missing: MissingDatePart[] = []

  let yearOk = false
  if (start.year && yearInText(source, start.year)) {
    if (yearInText(dateText, start.year)) yearOk = true
    else {
      // The year stands elsewhere ("Programme 2027"). Take it only when it
      // makes an upcoming date that fits the printed weekday.
      const date = `${start.year}-${start.monthDay}`
      yearOk =
        date >= new Date(input.now.getTime() - DAY_MS).toISOString().slice(0, 10) &&
        (weekday === null || weekdayOf(date) === weekday)
    }
  }
  if (!yearOk) missing.push('year')
  if (!time && !multiDay) missing.push('time')

  const question: DateQuestion = {
    missing,
    month_day: start.monthDay,
    time,
    end,
    occurrences: yearOk ? [] : nextOccurrences(start.monthDay, input.now),
    weekday,
  }
  if (!yearOk) return { start: null, end: null, question }
  const settled = applyDate(question, `${start.year}-${start.monthDay}`)
  return { ...settled, question: missing.length > 0 ? question : null }
}

/**
 * For scans nobody is looking at (watched sites). A printed weekday picks one
 * of the next two years; without it nothing is assumed and null is returned.
 */
export function settleByWeekday(q: DateQuestion): { start: string; end: string | null } | null {
  if (q.missing.includes('date') || q.weekday === null) return null
  const fits = q.occurrences.filter((d) => weekdayOf(d) === q.weekday)
  return fits.length === 1 ? applyDate(q, fits[0]) : null
}
