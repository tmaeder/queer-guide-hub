# Translation review: 13 new interface strings

Machine-translated on 2026-11-28 for the content UX backlog (PR #5885). Each needs a native speaker to check it.

How to review: for each row, read the English and the context, then mark the translation **OK** or write a correction. `{{name}}` placeholders must stay exactly as they are (they are filled in by the app, e.g. a date or a shop name).

Source: `src/i18n/locales/<lang>.json` on `main`.

## English source (for reference)

| # | Key | English | Where it appears |
|---|---|---|---|
| 1 | `marketplace.detail.soldByCheckout` | Sold by {{seller}}. You pay on their site. | Product page: who sells the item, shown beside the buy button |
| 2 | `marketplace.detail.linkBrokenOn` | This shop link failed our last check ({{date}}). The page may be gone. | Product page warning: the shop link failed on a given date |
| 3 | `marketplace.detail.linkBroken` | This shop link failed our last check. The page may be gone. | Product page warning: the shop link failed (no date known) |
| 4 | `marketplace.detail.linkBrokenContact` | Try the contact options below. | Follow-up to the broken-link warning: what the reader can do |
| 5 | `marketplace.detail.linkStaleOn` | Link last verified {{date}}. The price or page may have changed. | Product page note: the link was last checked on a given date |
| 6 | `marketplace.detail.linkStale` | Link not verified recently. The price or page may have changed. | Product page note: the link has not been checked recently |
| 7 | `pages.personalities.ui.lifeFacts` | Life facts | Heading on a person profile above birth/death facts |
| 8 | `pages.groupDetail.about.noRulesOrganiser` | No rules yet. Rules tell people what to expect before they join. | Group page, shown to the organiser when the group has no rules |
| 9 | `pages.groupDetail.about.addRules` | Ask the team to add rules | Link for the organiser: asks the Queer Guide team to add rules |
| 10 | `pages.groupDetail.about.memberTitle` | Rules and privacy | Group page section heading shown to members |
| 11 | `pages.groupDetail.about.visibilityMember` | Who can see what | Group page heading for members: who can see the group and its posts |
| 12 | `country.moreCities` | More cities | Country page link to the full list of its cities |
| 13 | `milestones.sidebar.visit` | Visit this history | History milestone sidebar heading: places to visit today |

## German (`de`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | Verkauft von {{seller}}. Du bezahlst auf deren Website. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | Dieser Shop-Link ist bei unserer letzten Prüfung fehlgeschlagen ({{date}}). Die Seite existiert möglicherweise nicht mehr. |  |
| 3 | This shop link failed our last check. The page may be gone. | Dieser Shop-Link ist bei unserer letzten Prüfung fehlgeschlagen. Die Seite existiert möglicherweise nicht mehr. |  |
| 4 | Try the contact options below. | Versuche es über die Kontaktmöglichkeiten unten. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | Link zuletzt geprüft am {{date}}. Preis oder Seite können sich geändert haben. |  |
| 6 | Link not verified recently. The price or page may have changed. | Link länger nicht geprüft. Preis oder Seite können sich geändert haben. |  |
| 7 | Life facts | Lebensdaten |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | Noch keine Regeln. Regeln zeigen, was Leute vor dem Beitritt erwartet. |  |
| 9 | Ask the team to add rules | Bitte das Team, Regeln hinzuzufügen |  |
| 10 | Rules and privacy | Regeln und Privatsphäre |  |
| 11 | Who can see what | Wer was sehen kann |  |
| 12 | More cities | Weitere Städte |  |
| 13 | Visit this history | Diese Geschichte besuchen |  |

## French (`fr`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | Vendu par {{seller}}. Vous payez sur son site. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | Ce lien de boutique a échoué lors de notre dernière vérification ({{date}}). La page n’existe peut-être plus. |  |
| 3 | This shop link failed our last check. The page may be gone. | Ce lien de boutique a échoué lors de notre dernière vérification. La page n’existe peut-être plus. |  |
| 4 | Try the contact options below. | Essayez les options de contact ci-dessous. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | Lien vérifié pour la dernière fois le {{date}}. Le prix ou la page a pu changer. |  |
| 6 | Link not verified recently. The price or page may have changed. | Lien non vérifié récemment. Le prix ou la page a pu changer. |  |
| 7 | Life facts | Repères biographiques |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | Pas encore de règles. Les règles indiquent à quoi s’attendre avant de rejoindre. |  |
| 9 | Ask the team to add rules | Demander à l’équipe d’ajouter des règles |  |
| 10 | Rules and privacy | Règles et confidentialité |  |
| 11 | Who can see what | Qui peut voir quoi |  |
| 12 | More cities | Plus de villes |  |
| 13 | Visit this history | Visiter cette histoire |  |

## Spanish (`es`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | Vendido por {{seller}}. Pagas en su web. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | Este enlace de la tienda falló en nuestra última comprobación ({{date}}). Puede que la página ya no exista. |  |
| 3 | This shop link failed our last check. The page may be gone. | Este enlace de la tienda falló en nuestra última comprobación. Puede que la página ya no exista. |  |
| 4 | Try the contact options below. | Prueba las opciones de contacto de abajo. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | Enlace verificado por última vez el {{date}}. El precio o la página pueden haber cambiado. |  |
| 6 | Link not verified recently. The price or page may have changed. | Enlace sin verificar recientemente. El precio o la página pueden haber cambiado. |  |
| 7 | Life facts | Datos biográficos |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | Aún no hay normas. Las normas explican qué esperar antes de unirse. |  |
| 9 | Ask the team to add rules | Pide al equipo que añada normas |  |
| 10 | Rules and privacy | Normas y privacidad |  |
| 11 | Who can see what | Quién puede ver qué |  |
| 12 | More cities | Más ciudades |  |
| 13 | Visit this history | Visita esta historia |  |

## Italian (`it`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | Venduto da {{seller}}. Paghi sul loro sito. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | Questo link del negozio non ha superato il nostro ultimo controllo ({{date}}). La pagina potrebbe non esistere più. |  |
| 3 | This shop link failed our last check. The page may be gone. | Questo link del negozio non ha superato il nostro ultimo controllo. La pagina potrebbe non esistere più. |  |
| 4 | Try the contact options below. | Prova le opzioni di contatto qui sotto. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | Link verificato l’ultima volta il {{date}}. Il prezzo o la pagina potrebbero essere cambiati. |  |
| 6 | Link not verified recently. The price or page may have changed. | Link non verificato di recente. Il prezzo o la pagina potrebbero essere cambiati. |  |
| 7 | Life facts | Dati biografici |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | Ancora nessuna regola. Le regole spiegano cosa aspettarsi prima di unirsi. |  |
| 9 | Ask the team to add rules | Chiedi al team di aggiungere regole |  |
| 10 | Rules and privacy | Regole e privacy |  |
| 11 | Who can see what | Chi può vedere cosa |  |
| 12 | More cities | Altre città |  |
| 13 | Visit this history | Visita questa storia |  |

## Portuguese (`pt`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | Vendido por {{seller}}. Você paga no site deles. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | Este link da loja falhou na nossa última verificação ({{date}}). A página pode não existir mais. |  |
| 3 | This shop link failed our last check. The page may be gone. | Este link da loja falhou na nossa última verificação. A página pode não existir mais. |  |
| 4 | Try the contact options below. | Tente as opções de contato abaixo. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | Link verificado pela última vez em {{date}}. O preço ou a página podem ter mudado. |  |
| 6 | Link not verified recently. The price or page may have changed. | Link não verificado recentemente. O preço ou a página podem ter mudado. |  |
| 7 | Life facts | Dados biográficos |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | Ainda não há regras. As regras mostram o que esperar antes de entrar. |  |
| 9 | Ask the team to add rules | Peça à equipe para adicionar regras |  |
| 10 | Rules and privacy | Regras e privacidade |  |
| 11 | Who can see what | Quem pode ver o quê |  |
| 12 | More cities | Mais cidades |  |
| 13 | Visit this history | Visite esta história |  |

## Russian (`ru`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | Продавец: {{seller}}. Оплата на их сайте. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | Эта ссылка на магазин не прошла нашу последнюю проверку ({{date}}). Страница могла исчезнуть. |  |
| 3 | This shop link failed our last check. The page may be gone. | Эта ссылка на магазин не прошла нашу последнюю проверку. Страница могла исчезнуть. |  |
| 4 | Try the contact options below. | Попробуйте способы связи ниже. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | Ссылка последний раз проверена {{date}}. Цена или страница могли измениться. |  |
| 6 | Link not verified recently. The price or page may have changed. | Ссылка давно не проверялась. Цена или страница могли измениться. |  |
| 7 | Life facts | Факты из жизни |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | Правил пока нет. Правила показывают, чего ждать до вступления. |  |
| 9 | Ask the team to add rules | Попросите команду добавить правила |  |
| 10 | Rules and privacy | Правила и приватность |  |
| 11 | Who can see what | Кто что видит |  |
| 12 | More cities | Другие города |  |
| 13 | Visit this history | Посетить эту историю |  |

## Arabic (`ar`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | يبيعه {{seller}}. تدفع على موقعهم. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | فشل رابط المتجر هذا في آخر فحص أجريناه ({{date}}). ربما لم تعد الصفحة موجودة. |  |
| 3 | This shop link failed our last check. The page may be gone. | فشل رابط المتجر هذا في آخر فحص أجريناه. ربما لم تعد الصفحة موجودة. |  |
| 4 | Try the contact options below. | جرّب خيارات التواصل أدناه. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | آخر تحقق من الرابط في {{date}}. ربما تغيّر السعر أو الصفحة. |  |
| 6 | Link not verified recently. The price or page may have changed. | لم يتم التحقق من الرابط مؤخرًا. ربما تغيّر السعر أو الصفحة. |  |
| 7 | Life facts | حقائق من حياته |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | لا توجد قواعد بعد. توضح القواعد ما يمكن توقعه قبل الانضمام. |  |
| 9 | Ask the team to add rules | اطلب من الفريق إضافة قواعد |  |
| 10 | Rules and privacy | القواعد والخصوصية |  |
| 11 | Who can see what | من يمكنه رؤية ماذا |  |
| 12 | More cities | مدن أخرى |  |
| 13 | Visit this history | زُر هذا التاريخ |  |

## Japanese (`ja`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | 販売者: {{seller}}。お支払いは販売者のサイトで行います。 |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | このショップのリンクは前回の確認({{date}})で失敗しました。ページが存在しない可能性があります。 |  |
| 3 | This shop link failed our last check. The page may be gone. | このショップのリンクは前回の確認で失敗しました。ページが存在しない可能性があります。 |  |
| 4 | Try the contact options below. | 下の連絡方法をお試しください。 |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | リンクの最終確認日: {{date}}。価格やページが変わっている可能性があります。 |  |
| 6 | Link not verified recently. The price or page may have changed. | リンクは最近確認されていません。価格やページが変わっている可能性があります。 |  |
| 7 | Life facts | 略歴 |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | まだルールがありません。ルールがあると、参加前に何を期待できるかがわかります。 |  |
| 9 | Ask the team to add rules | チームにルールの追加を依頼 |  |
| 10 | Rules and privacy | ルールとプライバシー |  |
| 11 | Who can see what | 誰が何を見られるか |  |
| 12 | More cities | その他の都市 |  |
| 13 | Visit this history | この歴史を訪ねる |  |

## Korean (`ko`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | 판매자: {{seller}}. 결제는 판매자 사이트에서 진행됩니다. |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | 이 상점 링크는 마지막 확인({{date}})에서 실패했습니다. 페이지가 사라졌을 수 있습니다. |  |
| 3 | This shop link failed our last check. The page may be gone. | 이 상점 링크는 마지막 확인에서 실패했습니다. 페이지가 사라졌을 수 있습니다. |  |
| 4 | Try the contact options below. | 아래 연락 방법을 이용해 보세요. |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | 링크 마지막 확인: {{date}}. 가격이나 페이지가 바뀌었을 수 있습니다. |  |
| 6 | Link not verified recently. The price or page may have changed. | 최근에 확인되지 않은 링크입니다. 가격이나 페이지가 바뀌었을 수 있습니다. |  |
| 7 | Life facts | 생애 정보 |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | 아직 규칙이 없습니다. 규칙은 가입 전에 무엇을 기대할지 알려줍니다. |  |
| 9 | Ask the team to add rules | 팀에 규칙 추가 요청하기 |  |
| 10 | Rules and privacy | 규칙 및 개인정보 |  |
| 11 | Who can see what | 누가 무엇을 볼 수 있는지 |  |
| 12 | More cities | 다른 도시 |  |
| 13 | Visit this history | 이 역사 방문하기 |  |

## Chinese (`zh`)

| # | English | Current translation | OK / correction |
|---|---|---|---|
| 1 | Sold by {{seller}}. You pay on their site. | 由 {{seller}} 销售。在其网站付款。 |  |
| 2 | This shop link failed our last check ({{date}}). The page may be gone. | 此商店链接在我们上次检查时失败({{date}})。页面可能已不存在。 |  |
| 3 | This shop link failed our last check. The page may be gone. | 此商店链接在我们上次检查时失败。页面可能已不存在。 |  |
| 4 | Try the contact options below. | 请尝试下方的联系方式。 |  |
| 5 | Link last verified {{date}}. The price or page may have changed. | 链接最后验证于 {{date}}。价格或页面可能已变化。 |  |
| 6 | Link not verified recently. The price or page may have changed. | 链接近期未验证。价格或页面可能已变化。 |  |
| 7 | Life facts | 生平资料 |  |
| 8 | No rules yet. Rules tell people what to expect before they join. | 尚无规则。规则让人们在加入前知道会遇到什么。 |  |
| 9 | Ask the team to add rules | 请团队添加规则 |  |
| 10 | Rules and privacy | 规则与隐私 |  |
| 11 | Who can see what | 谁能看到什么 |  |
| 12 | More cities | 更多城市 |  |
| 13 | Visit this history | 探访这段历史 |  |
