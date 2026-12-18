# Empty glossary rows: what to do with each

Measured on prod 2026-12-18: **215 active tags have no `description`**. 30 of them
are already handled by open PRs and are not sorted again here:

- #6854: `enemas` (description filled)
- #6856: `anal-fisting`, `anal-fingering`, `enema-play` (merged)
- #6858: 26 rows filled (bowling, news-education, gender-identity-disorder, the
  law and refugee rows, the sexual-health rows, safer-use-supplies,
  substance-dependence, anal-lube, bdsm-fetish-subculture, dungeon-monitor,
  event-organizer)

That leaves **185 rows**. None of them is `seo_indexable`, so no crawler sees them.

| Action | Rows |
|---|---|
| **Merge** into an active row that already has a description | 130 |
| **Define** (a real term with no live row covering it) | 32 |
| **Leave** (facet or generic word; not a glossary term) | 23 |

Every merge target below was checked: it is `active` and has a non-empty
description. Each merge mints an alias from the merged slug, so search on the old
word still lands on the right page.

## Merge (130)

### Consent & Negotiation (27)

| Row | Into |
|---|---|
| aftercare-cuddles | aftercare |
| condom-negotiation | negotiation |
| safer-sex-negotiation | negotiation |
| sexual-negotiation | negotiation |
| consent-and-kink | negotiation |
| consent-ambassadors | bystander-intervention |
| consent-and-bystander-intervention | bystander-intervention |
| consent-and-bystander-intervention-training-for-security-staff | bystander-intervention |
| consent-training-for-party-volunteers | bystander-intervention |
| consent-and-community-accountability | transformative-justice |
| consent-and-restorative-justice | restorative-justice |
| consent-and-trauma-informed-care | trauma-informed-care |
| consent-and-intersectionality | intersectional |
| consent-and-online-dating | digital-consent |
| consent-and-self-care | boundary |
| consent-and-cultural-sensitivity | consent |
| consent-and-lgbtq-relationships | consent |
| consent-and-non-verbal-communication | consent |
| consent-and-sex-education | consent |
| consent-education | consent |
| consent-in-relationships | consent |
| consent-pledge | consent |
| consent-refusal | consent |
| consent-signage | consent |
| consent-workshops | consent |
| respect-training | consent |
| trust-building | trust |

### Dynamics & Roles (9)

| Row | Into |
|---|---|
| bdsm-roles | power-exchange |
| bondage-and-discipline | bdsm |
| boss-secretary | roleplay |
| cornertime | punishment |
| deprivation | sensory-deprivation |
| face-slapping | slapping |
| fire-flogging | fire-play |
| internal-enslavement | total-power-exchange-tpe |
| mdlb | age-play |

### Fetishes (27)

| Row | Into |
|---|---|
| ashtray | human-ashtray |
| ass-licking | rimming |
| being-cummed-on | cum-fetish |
| being-overpowered | rough-sex |
| bellydancing | dancing |
| big-tits | breast |
| blushing | humiliation |
| butt-plugs-in-public | public-play |
| body-hair | hairy |
| emotional-masochism | masochism |
| emotional-sadism | sadism |
| face-sitting-smothering | face-sitting |
| foot-torment | foot-play |
| gagging-choked-by-cock | throat-fucking |
| geeks | nerds-geeks |
| glass-dildo | dildo |
| hot-oil-massages | erotic-massage |
| human-doll | doll |
| ice-cubes | temperature-play |
| impregnation-fantasy | breeding |
| military-interrogation | interrogation-play (after it is defined) |
| labret | body-modification |
| librarians | roleplay |
| medieval-devices | restraints |
| mistresses-with-strap-ons | strap-on |
| neck-biting | biting |
| nipple-piercing | body-modification |

`military-interrogation` can only run after `interrogation-play` is defined. `large-objects` (filed under Fetishes, listed under Gear below) waits for
`big-toys` the same way.

### Gear (2)

| Row | Into |
|---|---|
| gates-of-hell | cock-and-ball-torture |
| large-objects | big-toys (after it is defined) |

### Politics & Activism (35)

| Row | Into |
|---|---|
| advocacy-campaign | lgbtq-advocacy |
| advocacy-groups | lgbtq-advocacy |
| advocacy-protection | lgbtq-advocacy |
| international-lgbtq-rights-advocacy | lgbtq-advocacy |
| lgbt-advocacy | lgbtq-advocacy |
| lgbtq-action-campaigns | lgbtq-advocacy |
| anti-oppressive-movements | oppression |
| disability-advocacy | disability-rights |
| disability-advocate | disability-rights |
| lgbtqia-individuals-as-disability-advocates | disability-rights |
| feminist-activism | feminism |
| feminist-solidarity | feminism |
| gender-equality-advocacy | gender-equality |
| gender-issues | gender-equality |
| gender-justice | gender-equality |
| gender-equity | equity |
| racial-equity | equity |
| social-equity | equity |
| genderqueer-activism | trans-rights |
| international-solidarity | solidarity |
| lgbtq-activism | activism |
| political-activism | activism |
| youth-activism | activism |
| lgbtq-liberation | queer-liberation |
| lgbtq-visibility | visibility |
| lgbtqia-visibility-campaigns | visibility |
| non-binary-visibility | visibility |
| peaceful-protest | protest |
| political-mobilization | community-organizing |
| queer-anti-racist-activism | anti-racism |
| queer-anti-racist-coalitions | anti-racism |
| queer-empowerment | empowerment |
| racial-allyship | allyship |
| trans-allyship | allyship |
| social-inclusion | inclusion |

`peaceful-protest` goes to `protest`, not to the `freedom-of-assembly` its stub
links to: the row names an act, not the right.

### Practices & Play (30)

| Row | Into |
|---|---|
| anal-chastity | chastity-device |
| anal-creampie | creampie |
| animal-play | pet-play |
| assplay | anal |
| bdsm-pain-play | pain-play |
| bdsm-practice | bdsm |
| belly-punching | impact-play |
| belt-spanking | spanking |
| belt-whippings | whipping |
| breast-spanking | impact-play |
| breast-whipping | impact-play |
| clit-spanking | pussy-spanking |
| duck-bill | fisting |
| dunking | water-bondage |
| electrostimulation | electro |
| frogtie | futomomo (after it is defined) |
| erotic-hypnosis | hypnosis |
| erotic-spanking | spanking |
| fire-cupping | cupping |
| gorean-slave-positions | gorean |
| guiche-piercing | body-modification |
| hairbrush-spanking | spanking |
| hot-wax | wax-play |
| hypno-play | hypnosis |
| jack-off | masturbation |
| kicking | impact-play |
| kidnapping-play | abduction-play |
| light-bondage | bondage |
| making-out | kissing |
| otk-spanking | spanking |

`duck-bill` was listed as speculum in the first draft. Its approved aliases (Duckbill,
Duck Hand, Silent Duck) show it is the folded-hand shape used to start fisting.

`caging-confinement` was first listed as a merge into `cage`. `cage` is defined
as a penile chastity enclosure, while caging in kink means confining a person, so
it moved to Define. `condom-negotiation` stays a merge: the `negotiation` page
covers safer sex.

## Define (33)

These are real terms. No active row covers them, or other rows already point at
them.

- **Rope ties:** box-tie, crotch-rope, double-column-tie, futomomo (frogtie is
  its English name and merges into it),
  hip-harness, karada, kikkou, newaza, elbow-harness, covert-bondage,
  mummification, failsafe, caging-confinement
- **Impact and sensation:** flogging (`flogger` is the tool, not the act),
  hair-pulling, breast-torture, mind-control, body-paint
- **Roles and protocol:** kneeling, owned (13 uses),
  bladder-bowel-control, interrogation-play (then merge `military-interrogation`
  into it)
- **Sex acts:** handjob (`handjobs` is already merged into it, so the target of a
  merge has no description)
- **Gear and size:** big-toys (then merge `large-objects` into it), big-cock
- **Consent:** consent-violation, consent-check-ins
- **Politics:** performative-allyship, grassroots-movement, anti-oppression,
  social-exclusion
- **Needs care:** `bbc` (79 uses). Write it with the racial-fetishization context,
  not as a neutral size term.

`metal` (132 uses) is not on this list. Its stub links to `restraints`, but the word
could mean metal gear or metal music. Decide which sense from the rows that carry it
before writing anything.

## Leave (23)

- **Marketplace material facets (6):** mat-silicone (1,298 uses), mat-gold (513),
  mat-latex (471), mat-silver (306), mat-stainless-steel (170), mat-glass (63).
  They are filters, not glossary terms.
- **Generic words (7):** attention, honesty, respect, responsibility,
  mutual-respect, nonverbal-communication, lgbtq-issues. A definition of "honesty"
  adds nothing to a queer glossary. Two earlier passes reached the same decision on
  facet-style rows.
- **Coined or unsorted (5):** metal (decide its sense first, see above), accents,
  bald-girls, bisexual-masters-mistresses, affectionate-cruelty (no source could
  confirm the term, so a definition would be invented).
- **Facets on content that a merge would mis-tag (5):** aggression (4 news
  articles about homophobic violence would become `rough-sex`), 1950s-household (a
  TV history article would become `domestic-discipline`), corporal-punishment
  (a news article would become kink `punishment`), interrogation (a news article
  in the police sense would become `interrogation-play`), gloves (6 marketplace
  products would become `glove-fetish`). They are facets with the wrong category,
  not glossary terms; refiling them is a separate decision.


## How to run it

At about 10 seconds per merge on prod, 130 merges are about 22 minutes. Split them
into migrations of 25 merges or fewer, one per category group. Run the defines
first, because three merges target rows that are empty today
(`interrogation-play`, `big-toys` and `futomomo`).
