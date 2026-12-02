/**
 * Routes whose content is translated end to end, and so earn their own
 * per-locale canonical and hreflang alternates.
 *
 * Everything else canonicalises to the English page (see the middleware):
 * entity content is English-only, so /de/venues/x would be a duplicate. These
 * two pages are interface plus data labels, all translated into every site
 * locale (2026-11-29), so /de/tags/sti-guide is a German page, not a copy.
 * Add a route here only when that is true for it too.
 */
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, localizedUrl } from './routeMeta';

type Meta = { title: string; description: string };
type Locale = (typeof SUPPORTED_LOCALES)[number];

export const TRANSLATED_ROUTES: Record<string, Partial<Record<Locale, Meta>>> = {
  '/tags/sex-relationships': {
    de: {
      title: 'Sex & Beziehungen: Wohlbefinden, Sexspielzeug, Kink & BDSM | Queer Guide',
      description:
        'Entdecke sexuelles Wohlbefinden, Stellungen, Tipps, Beziehungen, Sexspielzeug, Kink und BDSM. Wähle ein Thema oder suche im Glossar.',
    },
    fr: {
      title: 'Sexe et relations : bien-être, sextoys, kink et BDSM | Queer Guide',
      description:
        'Explorez le bien-être sexuel, les positions, les conseils, les relations, les sextoys, le kink et le BDSM. Choisissez un sujet ou cherchez dans le glossaire.',
    },
    es: {
      title: 'Sexo y relaciones: bienestar, juguetes, kink y BDSM | Queer Guide',
      description:
        'Explora el bienestar sexual, las posiciones, los consejos, las relaciones, los juguetes, el kink y el BDSM. Elige un tema o busca en el glosario.',
    },
    pt: {
      title: 'Sexo e relações: bem-estar, brinquedos, kink e BDSM | Queer Guide',
      description:
        'Explore bem-estar sexual, posições, conselhos, relações, brinquedos, kink e BDSM. Escolha um tema ou pesquise no glossário.',
    },
    it: {
      title: 'Sesso e relazioni: benessere, sex toy, kink e BDSM | Queer Guide',
      description:
        'Esplora benessere sessuale, posizioni, consigli, relazioni, sex toy, kink e BDSM. Scegli un tema o cerca nel glossario.',
    },
    ru: {
      title: 'Секс и отношения: благополучие, игрушки, кинк и БДСМ | Queer Guide',
      description:
        'Узнайте о сексуальном благополучии, позах, советах, отношениях, игрушках, кинке и БДСМ. Выберите тему или воспользуйтесь глоссарием.',
    },
    ja: {
      title: 'セックスと関係性：ウェルビーイング、トイ、キンク、BDSM | Queer Guide',
      description:
        '性のウェルビーイング、体位、アドバイス、関係性、トイ、キンク、BDSMを探る。テーマを選ぶか、用語集で検索できます。',
    },
    ko: {
      title: '섹스와 관계: 웰빙, 성인용품, 킨크와 BDSM | Queer Guide',
      description:
        '성적 웰빙, 체위, 조언, 관계, 성인용품, 킨크와 BDSM을 살펴보세요. 주제를 선택하거나 용어집을 검색하세요.',
    },
    zh: {
      title: '性与关系：性福祉、情趣用品、Kink 与 BDSM | Queer Guide',
      description: '探索性福祉、体位、建议、关系、情趣用品、Kink 与 BDSM。选择主题或搜索术语表。',
    },
    ar: {
      title: 'الجنس والعلاقات: الرفاه والألعاب والكينك وBDSM | Queer Guide',
      description:
        'استكشف الرفاه الجنسي والوضعيات والنصائح والعلاقات والألعاب الجنسية والكينك وBDSM. اختر موضوعًا أو ابحث في المسرد.',
    },
  },
  '/tags/health': {
    de: {
      title: 'LGBTQ+ Gesundheit: Leitfäden & Ressourcen | Queer Guide',
      description:
        'Sexuelle Gesundheit, Chemsex, psychisches Wohlbefinden und geschlechtsangleichende Versorgung. Leitfäden lesen, Diagramme verstehen oder Unterstützung finden.',
    },
    fr: {
      title: 'Santé LGBTQ+ : guides et ressources | Queer Guide',
      description:
        'Santé sexuelle, chemsex, bien-être psychique et soins d’affirmation de genre. Trouver un guide, comprendre un schéma ou chercher du soutien.',
    },
    es: {
      title: 'Salud LGBTQ+: guías y recursos | Queer Guide',
      description:
        'Salud sexual, chemsex, bienestar mental y atención de afirmación de género. Encuentra una guía, comprende un gráfico o busca apoyo.',
    },
    pt: {
      title: 'Saúde LGBTQ+: guias e recursos | Queer Guide',
      description:
        'Saúde sexual, chemsex, bem-estar mental e cuidados de afirmação de género. Encontre um guia, compreenda um gráfico ou procure apoio.',
    },
    it: {
      title: 'Salute LGBTQ+: guide e risorse | Queer Guide',
      description:
        'Salute sessuale, chemsex, benessere mentale e cure di affermazione di genere. Trova una guida, comprendi un diagramma o cerca sostegno.',
    },
    ru: {
      title: 'Здоровье ЛГБТК+: руководства и ресурсы | Queer Guide',
      description:
        'Сексуальное здоровье, химсекс, психическое благополучие и гендерно-аффирмативная помощь. Найдите руководство, разберитесь в схеме или обратитесь за поддержкой.',
    },
    ja: {
      title: 'LGBTQ+の健康：ガイドと資料 | Queer Guide',
      description:
        '性の健康、ケムセックス、心の健康、ジェンダー肯定ケア。ガイドを探し、図表を理解し、支援につながる。',
    },
    ko: {
      title: 'LGBTQ+ 건강 가이드 및 자료 | Queer Guide',
      description:
        '성 건강, 켐섹스, 정신적 안녕과 성별 확정 의료. 가이드를 찾고, 도표를 이해하고, 지원을 알아보세요.',
    },
    zh: {
      title: 'LGBTQ+ 健康指南与资源 | Queer Guide',
      description: '性健康、药爱、心理健康与性别肯定医疗。查找指南、了解图表或寻求支持。',
    },
    ar: {
      title: 'أدلة وموارد صحة مجتمع LGBTQ+ | Queer Guide',
      description:
        'الصحة الجنسية والكيمسكس والعافية النفسية والرعاية المؤكدة للنوع الاجتماعي. ابحث عن دليل أو افهم مخططًا أو اطلب الدعم.',
    },
  },
  '/tags/interactions': {
    de: {
      title: 'Wechselwirkungen von Drogen | Queer Guide',
      description:
        'Welche Substanzen zusammen gefährlich sind: eine Risikobewertung für jedes Paar, mit der Harm-Reduction- oder Behördenquelle, die sie bewertet hat.',
    },
    fr: {
      title: 'Tableau des interactions entre drogues | Queer Guide',
      description:
        'Quelles substances sont dangereuses à combiner : une évaluation du risque pour chaque paire, avec la source de réduction des risques ou réglementaire qui l’a évaluée.',
    },
    es: {
      title: 'Tabla de interacciones entre drogas | Queer Guide',
      description:
        'Qué sustancias son peligrosas de combinar: una valoración del riesgo para cada par, con la fuente de reducción de daños o reguladora que la evaluó.',
    },
    pt: {
      title: 'Tabela de interações entre drogas | Queer Guide',
      description:
        'Quais substâncias são perigosas de combinar: uma avaliação de risco para cada par, com a fonte de redução de danos ou reguladora que a avaliou.',
    },
    it: {
      title: 'Tabella delle interazioni tra droghe | Queer Guide',
      description:
        'Quali sostanze sono pericolose da combinare: una valutazione del rischio per ogni coppia, con la fonte di riduzione del danno o regolatoria che l’ha valutata.',
    },
    ru: {
      title: 'Таблица взаимодействия веществ | Queer Guide',
      description:
        'Какие вещества опасно сочетать: оценка риска для каждой пары со ссылкой на источник снижения вреда или регулятора, который её дал.',
    },
    ja: {
      title: '薬物相互作用チャート | Queer Guide',
      description:
        '組み合わせると危険な物質は何か。組み合わせごとのリスク評価と、それを評価したハームリダクションまたは規制機関の出典。',
    },
    ko: {
      title: '약물 상호작용 차트 | Queer Guide',
      description:
        '함께 쓰면 위험한 물질은 무엇일까요? 조합마다의 위험 평가와 이를 평가한 위해감소 또는 규제 기관 출처.',
    },
    zh: {
      title: '药物相互作用表 | Queer Guide',
      description:
        '哪些物质一起使用很危险：每种组合的风险评级，并注明作出评估的减害或监管机构来源。',
    },
    ar: {
      title: 'جدول تداخلات المواد | Queer Guide',
      description:
        'ما المواد التي يكون الجمع بينها خطيرًا: تقييم للمخاطر لكل زوج، مع ذكر مصدر الحد من الضرر أو الجهة التنظيمية التي قيّمته.',
    },
  },
  '/tags/sti-guide': {
    de: {
      title: 'STI-Leitfaden: Übertragung, Tests, Schutz | Queer Guide',
      description:
        'Wie sich STIs übertragen, wann ein Test sie nachweisen kann und welche Schutzmethode vor welcher Infektion schützt. Ein Harm-Reduction-Nachschlagewerk.',
    },
    fr: {
      title: 'Guide des IST : transmission, dépistage, protection | Queer Guide',
      description:
        'Comment les IST se transmettent, quand un test peut les détecter et quelle méthode de prévention protège contre quelle infection. Une référence de réduction des risques.',
    },
    es: {
      title: 'Guía de ITS: transmisión, pruebas, protección | Queer Guide',
      description:
        'Cómo se transmiten las ITS, cuándo una prueba puede detectarlas y qué método de prevención protege contra cada infección. Una referencia de reducción de daños.',
    },
    pt: {
      title: 'Guia de ISTs: transmissão, testagem, proteção | Queer Guide',
      description:
        'Como as ISTs são transmitidas, quando um teste pode detectá-las e qual método de prevenção protege contra cada infecção. Uma referência de redução de danos.',
    },
    it: {
      title: 'Guida alle IST: trasmissione, test, protezione | Queer Guide',
      description:
        'Come si trasmettono le IST, quando un test può rilevarle e quale metodo di prevenzione protegge da quale infezione. Un riferimento di riduzione del danno.',
    },
    ru: {
      title: 'Гид по ИППП: передача, тестирование, защита | Queer Guide',
      description:
        'Как передаются ИППП, когда тест может их выявить и какой метод профилактики защищает от какой инфекции. Справочник по снижению вреда.',
    },
    ja: {
      title: '性感染症ガイド：感染経路・検査・予防 | Queer Guide',
      description:
        '性感染症がどのように広がるか、いつ検査で検出できるか、どの予防法がどの感染症を防ぐか。ハームリダクションのための参考資料。',
    },
    ko: {
      title: '성병 가이드: 전파, 검사, 예방 | Queer Guide',
      description:
        '성병이 어떻게 전파되는지, 언제 검사로 확인할 수 있는지, 어떤 예방법이 어떤 감염을 막는지. 위해감소 참고 자료.',
    },
    zh: {
      title: '性传播感染指南：传播、检测、防护 | Queer Guide',
      description:
        '性传播感染如何传播、检测何时能发现，以及哪种预防方法能防护哪种感染。一份减害参考资料。',
    },
    ar: {
      title: 'دليل العدوى المنقولة جنسيًا: الانتقال والفحص والوقاية | Queer Guide',
      description:
        'كيف تنتقل العدوى المنقولة جنسيًا، ومتى يمكن للفحص كشفها، وأي وسيلة وقاية تحمي من أي عدوى. مرجع للحد من الضرر.',
    },
  },
};

export interface TranslatedHead {
  /** Self-canonical for this locale's URL. */
  canonical: string;
  /** Localised title/description, or undefined for the default locale. */
  meta?: Meta;
  /** One <link rel="alternate" hreflang> per locale, plus x-default. */
  alternates: string[];
}

function alternateLinks(basePath: string, locales: readonly string[]): string[] {
  return [
    ...locales.map(
      (l) => `<link rel="alternate" hreflang="${l}" href="${localizedUrl(l, basePath)}">`,
    ),
    `<link rel="alternate" hreflang="x-default" href="${localizedUrl(DEFAULT_LOCALE, basePath)}">`,
  ];
}

/**
 * Head overrides for a detail page whose row carries translations in
 * `translatedLocales`. English plus those locales are each their own page; a
 * locale the row lacks keeps the English canonical, since it is a duplicate.
 */
export function translatedDetailHead(
  basePath: string,
  locale: string | null | undefined,
  translatedLocales: readonly string[] | undefined,
): TranslatedHead | null {
  const available = SUPPORTED_LOCALES.filter(
    (l) => l === DEFAULT_LOCALE || (translatedLocales ?? []).includes(l),
  );
  if (available.length < 2) return null;
  const lang = locale ?? DEFAULT_LOCALE;
  if (!(available as readonly string[]).includes(lang)) return null;
  return {
    canonical: localizedUrl(lang, basePath),
    alternates: alternateLinks(basePath, available),
  };
}

/** Head overrides for a translated route, or null when the route is not one. */
export function translatedRouteHead(
  basePath: string,
  locale: string | null | undefined,
): TranslatedHead | null {
  const route = TRANSLATED_ROUTES[basePath];
  if (!route) return null;
  const lang = (locale ?? DEFAULT_LOCALE) as Locale;
  return {
    canonical: localizedUrl(lang, basePath),
    meta: route[lang],
    alternates: alternateLinks(basePath, SUPPORTED_LOCALES),
  };
}
