import { isPublishedKnowledgeEntry } from '../../config/knowledgeSections';

// Only the knowledge view is consolidated. Catalogue IDs, filters and original
// definitions stay separate, including distinct roles in the same article.
export const termsByArticle = new Map<string, string[]>([
  ['aftercare', ['after-scene-drop', 'aftercare-specialist']],
  ['auralism', ['auralist']],
  ['ball-busting', ['ballbustee', 'ballbuster']],
  ['balloon-fetish', ['balloon', 'looner']],
  ['biting', ['bite-switch', 'bitee', 'biter']],
  ['blood-play', ['blood-player']],
  ['bondage', ['bondage-bottom', 'bondage-slut', 'bondage-switch', 'bondage-top']],
  [
    'brat',
    [
      'brat-breaker',
      'brat-enabler',
      'brat-handler',
      'brat-king',
      'brat-queen',
      'brat-tamer',
      'brat-wrangler',
      'bratty-bottom',
      'bratty-dom-bratty-domme',
      'bratty-little',
      'bratty-princess',
      'bratty-sub',
      'bratty-switch',
      'bratty-top',
      'elder-brat',
      'spoiled-brat',
    ],
  ],
  ['camp', ['camp-campy']],
  ['chain-bondage', ['chain-bottom', 'chain-switch', 'chain-top']],
  ['collaring', ['collared', 'self-collared', 'uncollared']],
  ['community-center', ['kindness']],
  ['consent', ['fantasy-pushing', 'kink-dispenser']],
  ['cross-dresser', ['crossdresser-transvestite']],
  [
    'cuddling',
    [
      'big-spoon',
      'cuddle-switch',
      'cuddle-top',
      'cuddlee',
      'cuddler',
      'little-spoon',
      'middle-spoon',
    ],
  ],
  ['diaphragm-contraceptive', ['diaphragm']],
  ['divorce', ['divorced']],
  ['domspace', ['daddyspace']],
  ['drag', ['alliteration', 'makeup', 'rhinestones']],
  ['edge-play', ['edge-bottom', 'edge-player', 'edge-switch', 'edge-top']],
  ['electro', ['electro-bottom', 'electro-slut', 'electro-switch', 'electro-top']],
  ['energy-play', ['energy-bottom', 'energy-player', 'energy-switch', 'energy-top']],
  ['event-safety', ['facilitator', 'organizer']],
  ['feedism', ['feedee', 'feeder']],
  ['feminization', ['feminizee', 'feminizer']],
  ['fetish', ['fetishist']],
  [
    'fire-play',
    [
      'fire-bottom',
      'fire-bunny',
      'fire-fairy',
      'fire-masochist',
      'fire-sadist',
      'fire-slut',
      'fire-switch',
      'fire-top',
    ],
  ],
  ['fisting', ['fistee', 'fister', 'fisting-bottom', 'fisting-switch', 'fisting-top']],
  ['flirting', ['flirt']],
  ['foot-play', ['foot-bottom', 'foot-slut', 'foot-switch', 'foot-top']],
  ['friendship', ['friends-with-mutual-feelings', 'kissing-friends', 'platonic-with-benefits-pwb']],
  ['gag', ['gag-bottom', 'gag-slut', 'gag-top']],
  ['gooning', ['gooner', 'goonette']],
  ['group-sex', ['foursome', 'moresome']],
  ['handkerchief-code', ['the-hanky-code']],
  ['hiv', ['hiv-aids']],
  [
    'honorifics',
    [
      'duchess',
      'empress',
      'jarl',
      'lady',
      'lord',
      'maam',
      'madame',
      'mademoiselle',
      'miss',
      'monsieur',
      'pharaoh',
      'sensei',
      'sir',
    ],
  ],
  ['hpv', ['human-papillomavirus-hpv']],
  [
    'impact-play',
    ['impact-bottom', 'impact-model', 'impact-partner', 'impact-switch', 'impact-top'],
  ],
  ['inclusive-education', ['teacher']],
  ['intimate-partner-violence', ['intimate-partner-abuse']],
  ['key-holder', ['chastity-key-holding']],
  ['leadership', ['coach', 'leader']],
  [
    'leather',
    [
      'leather-bottom',
      'leather-cat',
      'leather-dog',
      'leather-pet',
      'leather-pony',
      'leather-pup',
      'leather-slut',
      'leather-top',
    ],
  ],
  ['lgbt-music', ['call-and-response']],
  ['lgbtq-cinema', ['animation']],
  [
    'lgbtq-fashion',
    [
      'neoprene-clothing',
      'pleather-clothing',
      'polyurethane-clothing',
      'shiny-clothing',
      'silicone-clothing',
    ],
  ],
  [
    'masochism',
    [
      'emotional-masochist',
      'hard-masochist',
      'intellectual-masochist',
      'pleasure-masochist',
      'service-masochist',
      'smart-ass-masochist',
      'soft-masochist',
    ],
  ],
  ['masturbation', ['onanism']],
  ['medical-play', ['doctor', 'patient']],
  ['metamour', ['nesting-metamours']],
  ['monogamy', ['monogamous']],
  [
    'mummification-bondage',
    ['mummification-bottom', 'mummification-bunny', 'mummification-switch', 'mummification-top'],
  ],
  ['needle-play', ['needle-bottom', 'needle-switch', 'needle-top']],
  [
    'negotiation',
    [
      'consent-aftercare-boundaries-intentions-negotiation-and-safety-cabins',
      'redding-out',
      'rope-compatibility-checks',
      'spotter',
    ],
  ],
  ['online-abuse-reporting', ['sock-puppet']],
  ['orgasm-denial', ['denial-bottom', 'denial-player', 'denial-switch', 'denial-top']],
  ['partner', ['boyfriend', 'girlfriend', 'life-partner']],
  [
    'pegging',
    ['pegging-bottom', 'pegging-princess', 'pegging-queen', 'pegging-slut', 'pegging-top'],
  ],
  [
    'pet-play',
    [
      'alpha-pet',
      'lap-pet',
      'pampered-pet',
      'pet-owner',
      'pet-sitter',
      'pet-trainer',
      'service-pet',
    ],
  ],
  ['photography', ['photographer', 'videographer']],
  ['polyamory', ['poly-group', 'polyverse']],
  ['pony-play', ['pony']],
  ['pride-festival', ['news-pride']],
  [
    'primal-play',
    [
      'primal-bottom',
      'primal-dom',
      'primal-hunter',
      'primal-huntress',
      'primal-masochist',
      'primal-mate',
      'primal-partner',
      'primal-pet',
      'primal-sadist',
      'primal-sadomasochist',
      'primal-sensualist',
      'primal-switch',
      'primal-top',
    ],
  ],
  ['queer-art', ['artist']],
  [
    'queer-literature',
    ['genre-biography', 'genre-fiction', 'genre-memoir', 'genre-poetry', 'poet', 'writer'],
  ],
  ['queer-performance', ['dancer', 'performance-artist']],
  ['relationship-anarchy', ['relationship-anarchist']],
  [
    'roleplay',
    [
      'board-member',
      'captain',
      'chauffeur',
      'circus-master',
      'circus-mistress',
      'evil-scientist',
      'roleplayer',
      'sailor',
    ],
  ],
  ['rope-bondage', ['rope-bottom', 'rope-top']],
  [
    'rope-bondage-terms',
    [
      'rope-bat',
      'rope-brat',
      'rope-bunny',
      'rope-dummy',
      'rope-eel',
      'rope-goddess',
      'rope-gremlin',
      'rope-kitten',
      'rope-menace',
      'rope-model',
      'rope-monkey',
      'rope-partner',
      'rope-princess',
      'rope-slut',
      'rope-switch',
      'rope-toy',
    ],
  ],
  [
    'rubber',
    [
      'latex-bottom',
      'latex-clothing',
      'latex-kitten',
      'latex-mistress',
      'latex-pony',
      'latex-pup',
      'latex-slut',
      'latex-switch',
      'latex-top',
      'latex-toy',
      'rubber-clothing',
      'rubber-fetish',
      'rubberist',
    ],
  ],
  [
    'sadism',
    [
      'emotional-sadist',
      'hard-sadist',
      'intellectual-sadist',
      'pleasure-sadist',
      'service-sadist',
      'smart-ass-sadist',
    ],
  ],
  [
    'sadomasochism',
    [
      'emotional-sadomasochist',
      'intellectual-sadomasochist',
      'pleasure-sadomasochist',
      'service-sadomasochist',
      'smart-ass-sadomasochist',
    ],
  ],
  ['safer-sex', ['risk-aware-virus-exposure-rave']],
  ['safety-planning', ['exit-strategy']],
  ['sensation-play', ['sensation-bottom', 'sensation-slut', 'sensation-switch', 'sensation-top']],
  ['sex-party', ['sexparty']],
  ['spanking', ['spankee', 'spanker', 'spanko']],
  ['sti-testing', ['8-panel-sti-test']],
  ['support', ['emotional-support', 'emotional-support-human-esh', 'victim']],
  [
    'switch',
    [
      'bottom-leaning-switch',
      'dom-leaning-switch',
      'sub-leaning-switch',
      'switchtress',
      'top-leaning-switch',
      'versatile-switch',
    ],
  ],
  [
    'threesome',
    [
      'fff-threesome',
      'ffm-threesome',
      'fmf-threesomes',
      'mfm-threesome',
      'mmf-threesomes',
      'mmm-threesome',
    ],
  ],
  ['tickling', ['tickle-switch', 'tickle-toy', 'ticklee', 'tickler']],
  ['trauma-informed-care', ['trauma-awareness']],
  ['triad', ['throuple']],
  ['voyeurism', ['voyeur']],
  ['wax-play', ['wax-bottom', 'wax-switch', 'wax-top']],
]);
export const articleByTerm = new Map(
  [...termsByArticle].flatMap(([article, terms]) => terms.map((term) => [term, article] as const)),
);

const filters = new Set(
  `abseiling aunt conditions-disorders conference cosbied doppelkopf engaged
evolving exploring festival guitarist hedonistic horny-net-geek-hng married
martial-arts model monster niece not-applicable philosopher science
separated single spider staff strawberry student tiger
triathlon undecided villa workshop`.split(/\s+/),
);
const glossary = new Set(
  `69-position 88-sex-position abasiophilia abduction-play ablutophilia abrasion-play acault
acrotomophilia adult-baby adult-baby-diaper-lover-abdl adult-nursing-relationship adventurer aesthetic-exhibitionist aesthetic-fetishist
affection affection-slut affectionate-domination aftercare-buddy aftercare-room agalmatophilia age-dreaming
age-play ageplayer agonophilia agoraphilia ai-in-bdsm aibunawa air-tight
algolagnia alien alpha alpha-brat alpha-slave alpha-submissive alpha-woman
amazon ambiamorous amychophilia anaconda anal-angel anal-bate anal-beads
anal-hook anal-master anal-only-d-s anal-plug anal-pounding anal-princess anal-sex
anal-slut anal-toy anal-whore analytikink anchor-partner angel anguisette
antagonist antagonizer anthropologist anvil aphephilia apprentice aquaphilia
archangel armpit-fetish ass-fetish ass-job ass-master ass-play ass-to-mouth
ass-worship asswhore attention-seeker attention-slut attention-whore attunement-play autoeroticism
autofellatio baby baby-bat babyboy babydoll babyghoul babygirl
babysitter backshot bad-boy bad-girl badge-bunny badussy bagpiping
bakushi ball-kicking ball-stretching basorexic bastinado bat battle-sub
bbw bear-chaser beast beauty bedroom-dom bedroom-submissive behavior-modification
belly-button-fetish belly-play belly-stuffing bellyriding best-friend beta big
big-brother big-sister bimbo bimboification bimbomaker bimbro bird
bitch bite-risk blindfold bloodbag blowbang blowjob blue-booty-buddy
blumpkin bobcat body-count body-worship body-writing bondage-bed bondage-harness
bonded bondmaid boner-donor boo book-daddy boot-bitch boot-blacking
boot-fetish boot-licking boot-slut boot-worship bootblack boss bossy-bottom
bottom-bitch box-stocks boypussy boytoy boywife branding bratochist
breakup breast-bondage breast-fetishism breath-play breeder breeding bromance
brother buck bukkake bull bully bunfuck bunny
bunny-play bunnygirl butch-bait butler butterfly caged cake-sitting
camming candaulism cane cangue capitalization-in-kink captive captor
car-play cardiophilia caregiver cast-fetish castration-play castrator castratrix
casual-sex cat catboy catgirl cattle-play celibate cell-popping
centaur chain-mouse chaos-creature chaos-cutie chaos-gremlin chaos-gremlin-tamer chaos-kitten
chaos-princess chaos-puppy chaos-rope chaos-switch chaos-top charge-master-charge-mistress chastity
chastity-belt chastity-cage chastity-device chastity-play chastity-plug chastity-queen cheirophilia
chemical-play chew-toy chubby-chaser cigarette-top cilice circumsexual clan
claustrophilia cleave-gag clit-and-pussy-torture-cpt clit-pumping clitoral-suction-toy clothing clown
clown-handler co-topping cock-box cock-enthusiast cock-milking cock-ring cock-sleeve
cock-slut cock-socket cock-warming cock-whore cock-worshipper collar comet-partner
commander common-knots-and-frictions-for-rope-bondage common-positions-for-rope-bondage common-ties-for-rope-bondage communication communion-dress companion
concubine concubus conditional-slave conditional-sub conductor connection-whore consort
constellation core-bdsm corruptor corset-training corsetry cosmic-polyamory coterie
cougar coulrophilia courtesan cousin cow cowboy cowboy-cowgirl
cowboy-fetish cowification coyote crafter cratolagnia cratosexual creampie
creampie-gangbang creature crew critter crucifixion-play crumbs crurophilia
crushing-on crybaby cryptid cub-chaser cuckcake cuckette cuckolding
cuckoldress cuckquean cuckslut cuddle-buddy cuddle-party cuddle-slut cuddly-mogwai
cuffs cum-eating cum-factory cum-fetish cum-on-command-coc cum-princess cum-slut
cum-tribute cumdrunk cumdump cumflation cumjob cumsicle cunnilinguist
cunnilingus-slave cunt cunt-busting cuntification cupcake curry-comb cuttlefish-method
cybersex cyborg dacryphilia daddy daddy-chaser daddy-dom damsel-in-distress
dark-age-play dark-dom dawg ddlb-kink-dynamic ddlg decorative-rope deep-throating
defilement degradation-play degradee degrader deity delta demdom
demon demon-daddy demon-mommy demoness demonette denied-slave denim
dependency destroy-dick-december deviant device-bondage devil devil-s-threesome devotee
devourer diaper-fetish diaper-lover diaperfur dick-on-a-stick dickdash dildo
dilf dining-at-the-y-daty dirty-girl dirty-talk disciplinarian discipline disciplinee
disobedience-play distance-control divine docking doe dogboy dogging
doggirl doggy-style doll dollification dollmaker dom-frenzy dom-me-tamer
domestic-discipline domestic-service-sub dominance dominant-bottom dominant-little dominant-masochist dominant-sadist
dominatrix domme don-t-ask-don-t-tell doraphilia dormaphilia double-barrel-blowjob double-blowjob
double-glazing double-penetration dragon dragonfly drone dronification dry-humping
duck duct-tape-bondage dumb-bitch dumbification duminant dungeon dungeon-master-dm
dynamic e-stim-machine ear-fetish ear-licking eater eating-fetish eating-pussy
edging eiffel-tower electricity-play emetophilia emophilia emotional-intimacy emotional-support-puppy
emotional-support-sadist emotional-support-sub empath enchantress encourager entity eproctophilia
erotic-massage escape-artist eternity-bracelet ethical-slut eudaimonist evil-twin exclusive
exhibitionism experimentalist exposure-play eye-contact eye-fucking face-farting face-fucking
face-sitting facial fae faggot fairy-gay-mother fairy-kink-daddy fairy-kink-mother
fallen-angel familiar farmer fear-of-commitment fear-of-intimacy fear-play felching
fellatio-slave fellatrix female-dominance female-led-relationship fembot femboydom fembull
femdaddy femdom-slave femdom-submissive feral feral-fuck-bunny feral-masochist feral-menace
feral-muse feral-princess-feral-prince feral-sadist ferret ferule fidget-toy figging
financial-domination findom-me fingering firefly first-girl fisting-daddy-fisting-mommy fisting-prince-fisting-princess
fitdom flashing flip flirtationship flock flogger floozy
floret-flort flow-state fluffing food-buddy food-daddy food-mommy food-player
foodslut fool foot-fetishist foot-goddess foot-lover foot-worship footboy
footgirl footjob footlady forced-gagging forced-orgasm forcefem forcemasc
foreplay formicophilia forniphilia forniphilic-gag foster-daddy foster-mommy fotboth
fox freak free-spirit free-use freestyle-bondage frog frottage
fuck-buddy fuck-puppet fuckalicious fuckbox fuckboy fuckdoll fucking-machine
fuckit-list fucklicking fuckslut fucktoy full-nelson funishment fur-clothing
furniture fursuit-handler fusion-bondage futanari fweeb gagging gainer
gamma gangbang gangbang-slut gaping gauntlets gear-fetishist genie
gentle-dom-me gentle-femdom gentleman gerontophilia giantess-fetish giantess-foot-slave giggle-bottom
giggle-masochist gilf gimp girl-next-door girlboss glass-licking-fetish glasses-fetish
glory-hole glove-fetish glucose-gardian goat goblin god goddess
goddex gokkun golden-retriever good-boy good-girl gorean graphoerotica
grappler gremlin grool grossdom group-masturbation group-worship guard-cat
guard-dog guardian guinea-pig gun-play guru hair-bondage hairjob
halfling hammer hand-feeding hand-puppet handcuffs handler hard-dom-me
hardpoint harem-holder harlot hashira hat-trick head-of-household healthy-relationship
heathen hedgehog heir helicockter hellion hellkitten hellpuppy
helper henchman heretic-fork hermit hierophilia high-heels-fetish high-protocol
himbo hobosexual hole hole-dozer homiesexual honey-pot hoods
hook-suspension hopeless-romantic host hot-aunty hotdogging hothusband hotwife
house houseboy housewife hubull hucow human-ashtray human-canvas
human-fleshlight human-furniture human-pet human-sexuality humbler humiliation humiliatrix
humor hunter huntress hussy hyena hypno-bottom hypno-top
ichinawa imp impact-tools in-a-hive-with in-cahoots in-service-to incest-play
incubus infidelity inflatable-ball inflatable-sleep-sack inflatee inflation-kink inflator
inner-thigh-spanking insertables inspection-play intercrural-sex international-kink-day intimacy intimate
intox-kink it-s-complicated jennings-gag jerk-off-instructions jester jilling-off joyfriend
kajira kajirus katoptronophilia keeper key-jewellery khteuy kiddo
kinderfur kindred-spirit king kink-sherpa kink-slut kinkster kinktrovert
kinky-fuckery kinkycule kissing kitsune kitten kitten-play klismaphilia
knife-play knight lab-rat lactation-play lady-of-the-manor ladybug lamb
lap-dance lash-bearer latex-family latex-princess leather-clothing leather-fetish leather-gloves-fetish
leather-lover leather-mistress leather-mommy leatherboi leathergirl level-party lifestyle-kink
lift-and-carry-l-c lingam-massage lion lioness little little-bear little-bitch
little-boy little-brother little-cow little-demon little-girl little-goddess little-lamb
little-monster little-one little-princess little-sister little-thing littlespace locktober
lone-wolf long-distance-dynamic looplok love love-doll love-languages lovedrug
lover lover-boy lover-girl ludophilia luna lycampire lycan
lycra-slut macaron macrophilia maestro maid maid-roleplay maid-service
maiden maintenance-spanking majordomo male-dominance male-masturbator maledom-submissive malewife
mama-bear mancunt mare-cunt marionette martymachlia masculinization mask
masochist masoslut massage-oil master meat meat-puppet meat-toilet
meatbag meerkat melolagnia member-of-a-house menace menophilia merkin
mermaid microphilia middlespace milf milk-slut milkmaid milkman
mind-fucks minion minotaur minx missionary mister mistress
mistrix mixed-wrestling moirail mommy mommy-dom-me mommy-domme-little-boy monarch
mono-poly monoamorous monsterfucker morning-sex morosexual mouse mouth-fetish
mouth-soaping muir-cap multitool munch-organizer muppet muscle-chaser muscle-daddy
muscle-mommy muscle-slut muscle-worship muse mushroom-stamp mutha mutt
mutual-masturbation muva mxstress mysophilia nala nantaimori narratophilia
nasophilia neck-fetish neglect-play nephew new-relationship-energy-nre nipple-clamps nipple-play
nipple-play-wrestling nipple-torture nipplegasm non-monogamous non-sexual-kink nose-hook novice-dom
nylon-fetish nymphic-domme nympho nyotaimori obedience-training object objectification
odalisque odaxelagnia offering oiketis olfactophilia omega omorashi
one-sided-nudity onion-booty onychophilia oral-body-modification oral-sex oral-slave orgasm-control
orgy otherpaw otter-chaser outdoor-bondage outdoor-sex outstroking over-the-knee-otk-spanking
ovipositor owner ownership-kink pacifier-gag pack padded padded-caregiver
paddle pain-bringer pain-play pain-princess pain-toy painslut panda
panther panther-girl panty-sniffing pantyboy papabear parent parental-controls
partial-power-exchange-ppe partialism partner-system partners-in-crime partners-in-mischief patriarch patron-saint
pay-for-play pay-pig pearling peer-rope pegtember penis-gag penis-pump
penis-shrinking penis-sleeve percussion-play perpetrator personal-assistant pervert pervertables
pest pet phallophilia phone-sex physical-attractiveness pick-up-play pig
pig-play piggy pilgrim-hat pillory pillow-prince pillow-princess pillow-queen
pincushion pirate piss-drinker piss-princess piss-puppy piss-slut pixie
plapgasm plapping platonic-crush platonic-partner play-fighting play-partner play-piercing
play-styles plaything playtoy pleaser pleasure-dom pleasure-princess pleasure-slave
pleasure-slut pleasure-sub pleasure-switch plecostomus plompzakken plumbing-fetish plushie
plushophilia polyandrous polycurious polyfidelity polygyny polyplatonic polysaturation
pompoir poop-desperation poppet porcelain-doll possession possum post-nut-clarity
post-orgasm-torture posture-clothing potty-princess power-neutral power-top praise-kink praise-princess
praise-slut predicament-bondage pregnancy-fetish premature-ejaculation-fetish-prejac-fetish pretzel prey priest
priestess primal primal-daddy primal-diva primal-lady primal-mommy primal-princess
primary-partner prince prince-s-wand princess princess-by-day-slut-by-night princess-domme princette
pro-domme proclivities-sexual professor programmer promiscuity promised property
prostate-stimulation prostate-stimulator protector protocol psychological-masochist psychrocism pubephilia
public-play public-reminder puddle punching-bag pup puppet puppeteer
puppyboy puppygirl pussy-spanking pussy-worship pussy-worshipper pvc pyrophilia
quacking queanbull queen queendom-queendomme queening raccoon race-play
ragdoll rape-play rascal rat rearrange-guts redophilia reindeer
relationship research-slut restraints retifism retreat reverse-blumpkin reynard
riding-crop rigger rigid-fiddle rimming ritual-object road-head robot
role-reversal romance rope rope-coven rope-dressing rope-family rope-jam
rope-pup rope-social ropetober rough-body-play rough-sex rubber-creature ruined-orgasm
run-a-train running-energy rusty-trombone sacred-play sacred-sexuality sacrificial-lamb sadist
sadist-bait sadistic-daddy sadistic-dom-me sadomasochist sadosexual safety-shears salirophilia
satellite-partner satyress satyric-dominant satyromaniac savage scarf-bondage scat-play
scene scene-partner scent-freak scissoring scopophilia scratching-post sea-queen
secondhand-sadist seduction selective-nympho selective-slut self-bondage self-spanker self-spanking
self-suspender self-suspension self-tyer self-tying semenawa sensation-stimulation-devices sensory-deprivation
sensory-play sensory-toy sensual-bdsm sensual-dominant sensual-master sensual-prey sensual-sadist
sensual-slave sensual-submissive sensual-switch sensualism sensualist servant serve-on-tiptoe
service-bottom service-brat service-cat service-daddy service-dom-me service-pup service-rigger
service-slave service-slut service-submissive service-switch service-top service-whore sex-geek
sex-kitten sex-slave sex-swing sexercise sexting sextoy sexual-masochist
sexual-positions sexual-sadist sexuationship shackler shade-of-my-heart shadow-daddy shallowing
shame shapeshifter shared-wife sharps-bottom sharps-switch sharps-top shaving
shemale shock-daddy-shock-mommy shoe-stealing shrimping sibling side-piece sigma
silly-goose silver-fox silver-fox-chaser simp sinner sir-boy siren
sissifier sissy sissy-maid-service sissygasm sister-slut sitter situationship
size-queen skunk skunkseeker slang slapper slasher slave
slave-girl-slave-boy slave-in-training slave-on-loan slave-training slut slut-in-training slut-tamer
slut-trainer slutface slutification slutty-princess small-penis-humiliation-sph smegma-fetish smoking-fetish
smoothie snack sneaky-link snow-bunny snowballing snugglefuck sober-kink
social-swinger soft-bottom soft-dom-soft-domme soft-goddess soft-kink soggy-muppet solo-player
somnophilia soroban soulmate sounding soundtrix sour-patch-kid sovereign
spaghetti-straight spandex-clothing spandex-slut spanking-fetish spanking-horse spare-tire-partner spectrophilia-phasmophilia
speculum spider-gag spinner spit-roast spit-slut spitting splosh
sports-kink spreader-bar spucking squeaky-toy squick squire squirting
squishy-toy st-andrews-cross stag stagging stay-at-home-dominant stay-at-home-sub steer
step-daddy step-mommy step-sister stigmatophilia stockings stocks stonewalling
straitjacket strap-on strap-on-domme strategically-placed-appendage strategically-placed-hole stray stretch-marks-fetish
stretching strip-rock-paper-scissors struggle-slut stunt-cock sub-frenzy subby-buddy subject
submission submissive-daddy submissive-masochist submissive-mommy submissive-sadist submissive-sister submissive-top
subslut succubus suffer-slut sufferer sugar-daddy sugar-mommy superhero
supplicant suspended-congress suspension suspension-frame swaffelen swimsuit-fetish swinging-sexual-practice
swiss-army-slut switch-daddy switchuationship sword-play taboo-kink taken-in-hand tamer
taskmaster teabagging teacher-s-pet tease tease-and-denial teased teasing
telemour temperature-play tempter-temptress teratophilia test-subject testicular-sex themdom
theyfriend thing thot thrall throat-fucking throat-goat throat-slayer
timophilia tit-fucking toilet toilet-slave tomcat tongue-fucking tongue-sucking
topping-from-the-bottom torturer total-bottom total-enclosure total-power-exchange-tpe total-top tower-bridge
toy toymaker tradhusband tradwife trainee trampling trans-new-world-order-tnwo
transformation trash tribe trichophilia trust trysexual tunnel-play
twin ukete uncle under-consideration under-protection unicorn uniform-fetish
unruly-submissive urethral-fuck urethral-sound urinal urophilia ussy vaccinophilia
vacuum-bed vacuum-cube vacuum-pump vamp vampire-bait vampire-concubine vampire-dom
vampire-gloves vampire-slut vampire-sub vampires vampiress vanilla vassal
vegansexual vers-bottom vers-top vertical-clitoral-hood-vch-piercing vibrator villain-villainess vinyl
violet-wand virgin virtuoso vivisector vixen volt-bunny volt-vixen
vorarephilia vulturing waif wand-teasing warlock warlord warrior
warrior-princess wartenberg-wheel water-bondage wax-slut wench werewolf western-bondage
wet-room wet-walk wetlook whip whip-catcher whip-wielder whipcasso
whipmaster whipper whipping-post white-knight whore whump wife
wireplay wizard womb-tattoo wooden-horse world-bdsm-day worshipped worshipper
wrapped-bondage wrathsponge xenophilia xylophilia yoke yoni-massage zaddy
zentai zombie zucchini`.split(/\s+/),
);
const specialist = new Set(
  `1-4-butanediol 17-beta-hydroxysteroid-dehydrogenase-3-deficiency 1cp-lsd 1p-eth-lad 1p-lsd 2-fa 2-fea
2-fluorodeschloroketamine 2-fma 25b-nboh 25c-nboh 25d-nbome 25i-nboh 25n-nbome
2c-b 2c-b-fly 2c-c 2c-d 2c-e 2c-p 2m2b
3-4-ctmp 3-fa 3-fea 3-fma 3-fpm 3-ho-pce 3-ho-pcp
3-mec 3-meo-pce 3-meo-pcmo 3-meo-pcp 3-mmc 3c-e 4-aco-det
4-aco-dipt 4-aco-dmt 4-aco-met 4-aco-mipt 4-fa 4-fluorofentanyl 4-fluoroisobutyrylfentanyl
4-fma 4-ho-det 4-ho-dipt 4-ho-dpt 4-ho-ept 4-ho-met 4-ho-mipt
4-ho-mpt 4-mec 4-meo-pcp 4f-apinaca 4f-eph 4f-mdmb-bica 4f-mdmb-binaca
4f-mdmb-pinaca 4f-mph 5-alpha-reductase-deficiency 5-apb 5-hydroxytryptophan 5-mapb 5-meo-dalt
5-meo-dibf 5f-ab-pinaca 5f-adbica 5f-akb48 5f-cumyl-pinaca 5f-mdmb-binaca 5f-mdmb-pica
5f-mdmb-pinaca 5f-pb-22 6-apdb ab-chminaca ab-fubinaca ab-pinaca abstinence
accessible-healthcare acetylfentanyl adb-4en-pinaca adb-5en-hexinaca adb-5f-butinaca adb-binaca adb-butinaca
adb-fubinaca adb-hexinaca adb-pinaca adhd adrafinil affirmative-action age-of-consent
age-regression age-regressor agoraphobia al-lad alcohol alcohol-poisoning ald-52
allergy-test allylescaline alpha-php alpha-pvp alprostadil am-694 amb-fubinaca
ambiguous-genitalia amenorrhoea amphetamine anabolic-steroids anal-cancer-screening anal-pap-smear androgen
androgen-insensitivity-syndrome aniracetam anorchia anovulation anti-androgen-therapy antibiotic-resistance antiretroviral-therapy
anus anxiety anxiety-disorders aphallia apica armodafinil aromatase-deficiency
aromatase-excess-syndrome artificial-insemination attachment-theory autism bacterial-vaginosis bad-trip balanitis
bareback bathroom-bills behavioral-therapy benign-prostatic-hyperplasia benzodiazepines benzydamine binding
bipolar-disorder birth-control birth-control-pill blackout-alcohol-induced-amnesia bladder-exstrophy blood-donation bloodborne-pathogens
bodily-integrity body-image bone-health bottom-surgery bowel-health breast breast-augmentation
breast-cancer-screening breast-reduction breast-self-examination breastfeeding bromantane bromazolam bromo-dragonfly
burnout butylone butyrfentanyl caffeine cancer-screening cannabis carfentanil
carisoprodol cathinones cervical-cancer-screening cervical-cap cervicitis cervix chancroid
childbirth childhood-trauma children-s-rights chlamydia circulatory-shock circumcision civil-rights
civil-society clinical-psychology clitoris clonazepam clonazolam clonidine cocaine
cognitive-behavioral-therapy-cbt coluracetam complex-post-traumatic-stress-disorder complex-trauma compulsive-sexual-behaviors-and-addiction compulsive-sexual-behaviour-disorder congenital-adrenal-hyperplasia
congenital-syphilis consent-for-medical-procedures contraceptive-counseling contraceptive-injection contraceptive-patch convention-against-torture convention-on-the-elimination-of-all-forms-of-discrimination-against-women
convention-on-the-rights-of-persons-with-disabilities convention-on-the-rights-of-the-child coping-strategies copper-iud cotton-fever cp-47-497 cpr
craving crimes-against-humanity criminalization cumyl-4cn-binaca cumyl-ch-megaclone cumyl-pinaca cyclopentyl-fentanyl
cyclopropylfentanyl cyclothymic-disorder datura dd-free death-penalty decriminalization dehydration
delayed-ejaculation deliriants delirium delusions depression deschloroetizolam deschloroketamine
desoxypipradrol det diagnosis dichloropane diclazepam dihydrocodeine dilator
dipentylone diphenidine dipt disability disability-rights displacement dissociation
dissociative-identity-disorder-did dissociatives dmt dob dpt drug-induced-psychosis drug-interactions
drug-tolerance dual-diagnosis dyspareunia dysthymia eating-disorders edmb-4en-pinaca edmb-pinaca
ejaculation ejaculatory-dysfunction elderly-rights electrolysis-laser-hair-removal emergency-contraception empathy end-of-life-issues
endocarditis endometriosis ephenidine epididymal-hypertension-blue-balls epididymitis ept equal-protection-clause
equality erectile-dysfunction erection escaline estrogen-vaginal-cream estrogens eth-cat
eth-lad ethnic-cleansing ethylmorphine ethylone ethylphenidate etodesnitazene etonitazene
etonitazepipne etonitazepyne etonogestrel-implant eutylone facial-feminization-surgery family-therapy feminizing-hormone-therapy
fentanyl fentanyl-test-strips fertility fertility-awareness-method fibroids flubromazepam flubromazolam
flunitazene foreskin freedom-of-assembly freedom-of-association freedom-of-expression freedom-of-movement freedom-of-religion
frotteuristic-disorder furanylfentanyl g-spot gabapentin gaff gatekeeping gender-affirming-care-coverage
gender-equality gender-marker gender-nullification generalized-anxiety-disorder-gad genetic-mosaicism geneva-conventions genital-examination
genital-warts genocide gonadal-dysgenesis gonorrhea granuloma-inguinale gratitude grief
grounding guilt hallucinations health-disparities health-education health-equity healthcare-access
heatstroke hepatitis hepatitis-a hepatitis-b hepatitis-c heroin herpes
hexedrone hiv-disclosure hormones hot-tub-folliculitis housing-equality human-rights human-rights-defender
human-rights-treaty-bodies humanistic-therapy hydromorphone hymen hyperfixation hyperfocus hypnosis
hypoactive-sexual-desire-dysfunction hypomania hysterectomy ibogaine inclusive-healthcare inclusive-sexuality-education-for-lgbtqia-individuals-with-disabilities incontinence
indigenous-rights inhalants intergenerational-trauma international-covenant-on-civil-and-political-rights international-covenant-on-economic-social-and-cultural-rights international-criminal-court international-law
intersexuality-and-mental-health intrauterine-device isolated-17-20-lyase-deficiency isopropylphenidate jacobs-syndrome jelqing jock-itch
jwh-018 jwh-073 jwh-081 jwh-210 jwh-359 kallmann-syndrome kaposi-s-sarcoma
karyotype kegel-exercises ketamine-bladder klinefelter-syndrome kratom labia labiaplasty
legislation lesbian-health lesbian-rights levamisole lgbtq-conscientious-objection-etc lgbtq-health lgbtqia-rights
libido lidocaine limerence lisdexamfetamine long-acting-cabotegravir lsa lsd
lsm-775 lsz lymphogranuloma-venereum maois marriage-counseling maternity-protection mcpp
mdai mdma mdmb-3en-butinaca mdmb-4en-pica mdmb-4en-pinaca mdmb-butinaca mdmb-fubthinaca
mdmb-pinaca mdpv mediation medical-decision-making medication-assisted-treatment meditation melatonin
men-mental-health men-who-have-sex-with-men menarche menopause menorrhagia-heavy-periods menstrual-cup menstrual-cycle
menstruation mental-health-assessment mental-health-parity mental-illness mescaline met methallylescaline
methaqualone methiopropamine methoxphenidine methoxyacetylfentanyl metizolam metodesnitazene metoidioplasty
mexedrone microdosing migrant-workers-rights mindfulness minority-rights mipt miscarriage
mmb-fubica molluscum-contagiosum motivation mpox mycoplasma-genitalium n-desethyl-etonitazene n-desethyl-isotonitazene
n-ethylpentylone n-pyrrolidino-protonitazene naloxone nbomes needle-exchange-program nerve-compression new-psychoactive-substances
news-discrimination nifoxipam nitazenes nitrous-oxide nm-2-ai non-discrimination noopept
o-desmethyltramadol o-pce obsessive-compulsive-disorder-ocd opioids opportunistic-infections oral-candidiasis-thrush orchiectomy
orgasm orgasmic-dysfunction ovary ovulation oxiracetam oxymorphone packing
panic-attack panic-disorder para-chlorofentanyl para-fluoroacetylfentanyl para-fluorobutyrylfentanyl paraphilias parental-rights-for-lgbtq-families
pce pcp pelvic-exam pelvic-floor-health pelvic-floor-muscles pelvic-inflammatory-disease-pid pelvic-organ-prolapse
penis penis-health-care pentedrone pentobarbital period-sex peripartum-depression personality-disorders
pethidine phalloplasty phenibut phenobarbital phenyl-fentanyl phenylpiracetam phobia
piracetam plastic-surgery pleasure pleasure-based-education plural pma pmma
point-of-care-testing police polycystic-ovary-syndrome porn-induced-erectile-dysfunction-pied post-traumatic-stress-disorder postcoital-dysphoria pramiracetam
pre-eclampsia pre-ejaculatory-fluid pregnancy premature-ejaculation premenstrual-dysphoric-disorder premenstrual-syndrome priapism
prison privacy-rights pro-lad procaine proctitis progesterone progestin-only-pill
prolintane propylhexedrine proscaline prosecution prostate-gland prostate-specific-antigen-psa-test protective-factors
protonitazene psilocybin psychedelic-therapy psychedelics psychoanalysis psychosis puberty
puberty-blockers pubic-lice-crabs pyrazolam queefing quetiapine racial-trauma reagent-testing
reasonable-accommodation recovery-position rectum refractory-period refugee-convention relaxation reparations
reproduction reproductive-health reproductive-rights reproductive-system resettlement resilience resistance-testing
restorative-justice right-to-a-fair-trial right-to-family right-to-life right-to-vote rule-of-law safe-consumption-site-supervised-injection-facility
safer-injecting safer-plugging safer-use-during-pregnancy safer-use-during-sex-work safer-use-in-prison-settings salvia-divinorum sanitary-pad
scabies schizoaffective-disorder schizophrenia scrotum seasonal-affective-disorder-sad secobarbital segregation
seizure self-care self-determination self-efficacy self-esteem semen-retention separation-anxiety-disorder
sepsis seroadaptation seroconversion serotonin-syndrome sex-education sex-worker-rights sexual-arousal
sexual-dysfunction sexual-function sexual-health sexual-rights sexual-slavery shigella silicone-injection
slavery smegma smoking social-anxiety-disorder social-security special-interest spermicide
spironolactone spotting ssris statelessness sterilization stimming stimulants
strategic-litigation stress substance-use sufentanil supportive-therapy surrogacy synthetic-cannabinoids
syphilis tampon tapentadol temazepam temporary-protection test-of-cure testicle
testicular-cancer-screening testicular-examination testicular-health-and-care testosterone-enanthate testosterone-replacement-therapy theacrine theanine
therapy thj-018 tianeptine tics title-ix tma-2 tma-6
tobacco top-surgery toxic-shock-syndrome transdermal-testosterone trauma treponemal-test trichomoniasis
tucking turner-syndrome-x u-47700 universal-declaration-of-human-rights ur-144 ureaplasma-urealyticum urethra
urethritis urinary-tract-infection uterus vaccination vagina vaginal-atrophy vaginal-contraceptive-ring
vaginal-discharge vaginal-dryness vaginismus vaginitis vaginoplasty valerylfentanyl vaping
vascular-health vasectomy venereophobia voice-therapy vulva vulval-self-exam war-crimes
whistleblower-protection women-s-rights women-who-have-sex-with-women wpath-standards-of-care xylazine yeast-infection yogyakarta-principles
yoni-egg zopiclone`.split(/\s+/),
);

export function knowledgeFormat(slug: string) {
  if (filters.has(slug) || articleByTerm.has(slug)) return 'hidden';
  if (glossary.has(slug)) return 'glossary';
  if (specialist.has(slug)) return 'reference';
  return 'article';
}
export function knowledgeRedirect(slug: string, search = '') {
  // Grouped entries retain their original individual route and gate.
  if (articleByTerm.has(slug)) return null;
  const params = new URLSearchParams(search);
  if (!filters.has(slug)) return null;
  if (slug === 'cosbied') return '/tags/sexual-assault';
  if (slug === 'horny-net-geek-hng') return '/tags/online-abuse-reporting';
  if (slug === 'conditions-disorders') return '/tags/mental-health';
  if (slug === 'not-applicable') return '/tags';
  params.set('q', slug.replaceAll('-', ' '));
  return '/search?' + params.toString();
}

// Grouping the index does not remove independently addressable entries from the
// sitemap. The edge sitemap retains its existing active/seo-indexable predicate.
export function includeKnowledgeSitemapEntry(slug: string) {
  return articleByTerm.has(slug) || knowledgeFormat(slug) !== 'hidden';
}

export function isKnowledgeArticle(tag: Parameters<typeof isPublishedKnowledgeEntry>[0]) {
  return knowledgeFormat(tag.slug ?? '') !== 'hidden' && isPublishedKnowledgeEntry(tag);
}
