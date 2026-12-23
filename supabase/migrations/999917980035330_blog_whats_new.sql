-- /blog becomes "What's new": a dated list of product updates.
--
-- The page existed as a "Blog Coming Soon" placeholder with no posts. Posts are
-- cms_pages rows with page_type 'blog_post' and parent_slug 'blog'; CMSRoutePage
-- lists them newest first and links each to /p/<slug>. New posts are added in
-- the CMS, no migration needed.
--
-- The hub update is guarded on the placeholder text, so an edit made in the CMS
-- first is kept. The post insert does nothing if the slug already exists.

update public.cms_pages
set title = 'What''s new',
    subtitle = 'Changes to Queer Guide, newest first',
    meta_title = 'What''s new | Queer Guide',
    meta_description = 'Changes and new features on Queer Guide, newest first.',
    body_html = '<p>New features and changes on Queer Guide, newest first. Found a problem or have an idea? Tell us on the <a href="/feedback">feedback board</a>.</p>',
    updated_at = now()
where slug = 'blog'
  and body_html like '%Blog Coming Soon%';

insert into public.cms_pages
  (slug, page_type, parent_slug, title, subtitle, excerpt, meta_title, meta_description,
   body_html, workflow_state, visibility_level, published_at, updated_at)
values
  ('whats-new-december-2026', 'blog_post', 'blog',
   'What''s new: December 2026',
   'Picture folders, awareness days, kink filters and faster pages',
   'Picture folders with per-member sharing, a page for every awareness day, kink and feature filters on events and venues, and faster venue and city pages.',
   'What''s new: December 2026 | Queer Guide',
   'Picture folders, awareness days, kink filters and faster pages on Queer Guide.',
   $DOC$<h2>Picture folders</h2>
<p>Your profile pictures now live in folders. Each folder has an audience, and you can share a folder with single members. Dating profiles use the same folders. Visitors see a watermarked preview; the original stays with you.</p>
<p>Public pictures can be tagged with glossary terms and shared in a tagged folder for 3 or 24 hours.</p>

<h2>Awareness days</h2>
<p>Every awareness day has its own page under <a href="/days">/days</a>, with its date in your country and the events and news linked to it.</p>

<h2>Kink and feature filters</h2>
<p>Events and venues can be filtered by features such as darkroom, sling, sauna, cruising area or dress code, and by kink. The full list is at <a href="/kinks">/kinks</a>.</p>

<h2>Safer locations</h2>
<p>Venues and events in countries that criminalise LGBTQ+ people are only shown to signed-in members. We now store only the city for these places and keep street addresses out of public reads and exports.</p>

<h2>Faster pages</h2>
<p>The venue list, city pages and the map load faster and no longer time out on large cities. Chats, filters and sticky bars stay below the iPhone status bar.</p>

<h2>Better listings</h2>
<ul>
<li>Events without their own image show a photo of the venue.</li>
<li>Venues and organisations can show photos from their own websites, after review.</li>
<li>Profile portraits show the photographer and the licence.</li>
<li>Passkey sign-in works again in the sign-in dialog.</li>
</ul>$DOC$,
   'published', 'public', '2026-12-23 09:00:00+00', now())
on conflict (slug) do nothing;

-- Translations. useCMSPage overlays cms_pages_translations for a non-English
-- UI; anon had no SELECT on the table (the RLS policy already limits reads to
-- published public pages), so nothing outside the admin ever saw a translation.
grant select on public.cms_pages_translations to anon;

insert into public.cms_pages_translations (page_id, locale, title, subtitle, body_html, updated_at)
select p.id, v.locale, v.title, v.subtitle, v.body_html, now()
from public.cms_pages p
cross join (values
    ('de', $T$Neuigkeiten$T$, $T$Änderungen an Queer Guide, die neuesten zuerst$T$, $T$<p>Neue Funktionen und Änderungen auf Queer Guide, die neuesten zuerst. Ein Problem gefunden oder eine Idee? Schreib uns auf dem <a href="/feedback">Feedback-Board</a>.</p>$T$),
    ('fr', $T$Nouveautés$T$, $T$Les changements sur Queer Guide, du plus récent au plus ancien$T$, $T$<p>Nouvelles fonctions et changements sur Queer Guide, du plus récent au plus ancien. Un problème ou une idée ? Dis-le-nous sur le <a href="/feedback">tableau des retours</a>.</p>$T$),
    ('es', $T$Novedades$T$, $T$Cambios en Queer Guide, los más recientes primero$T$, $T$<p>Nuevas funciones y cambios en Queer Guide, los más recientes primero. ¿Encontraste un problema o tienes una idea? Cuéntanoslo en el <a href="/feedback">tablón de comentarios</a>.</p>$T$),
    ('it', $T$Novità$T$, $T$Le modifiche a Queer Guide, dalle più recenti$T$, $T$<p>Nuove funzioni e modifiche su Queer Guide, dalle più recenti. Hai trovato un problema o hai un'idea? Scrivici sulla <a href="/feedback">bacheca dei feedback</a>.</p>$T$),
    ('pt', $T$Novidades$T$, $T$Mudanças no Queer Guide, das mais recentes para as mais antigas$T$, $T$<p>Novas funções e mudanças no Queer Guide, das mais recentes para as mais antigas. Encontrou um problema ou tem uma ideia? Conte pra gente no <a href="/feedback">quadro de feedback</a>.</p>$T$),
    ('ru', $T$Что нового$T$, $T$Изменения в Queer Guide, сначала новые$T$, $T$<p>Новые функции и изменения в Queer Guide, сначала новые. Нашли проблему или есть идея? Напишите нам на <a href="/feedback">доске отзывов</a>.</p>$T$),
    ('ja', $T$新着情報$T$, $T$Queer Guide の変更点（新しい順）$T$, $T$<p>Queer Guide の新機能と変更点を新しい順に掲載しています。不具合やアイデアは<a href="/feedback">フィードバックボード</a>でお知らせください。</p>$T$),
    ('ko', $T$새로운 소식$T$, $T$Queer Guide의 변경 사항, 최신순$T$, $T$<p>Queer Guide의 새 기능과 변경 사항을 최신순으로 정리합니다. 문제를 발견했거나 아이디어가 있다면 <a href="/feedback">피드백 게시판</a>에 알려 주세요.</p>$T$),
    ('zh', $T$最新动态$T$, $T$Queer Guide 的更新，按时间倒序$T$, $T$<p>Queer Guide 的新功能和改动，按时间倒序排列。发现问题或有想法？请在<a href="/feedback">反馈板</a>告诉我们。</p>$T$),
    ('ar', $T$ما الجديد$T$, $T$التغييرات في Queer Guide، الأحدث أولاً$T$, $T$<p>الميزات الجديدة والتغييرات في Queer Guide، الأحدث أولاً. وجدت مشكلة أو لديك فكرة؟ أخبرنا على <a href="/feedback">لوحة الملاحظات</a>.</p>$T$)
) as v(locale, title, subtitle, body_html)
where p.slug = 'blog' and p.title = 'What''s new'
on conflict (page_id, locale) do nothing;

insert into public.cms_pages_translations (page_id, locale, title, subtitle, body_html, updated_at)
select p.id, v.locale, v.title, v.subtitle, v.body_html, now()
from public.cms_pages p
cross join (values
    ('de', $T$Neuigkeiten: Dezember 2026$T$, $T$Bilderordner, Aktionstage, Kink-Filter und schnellere Seiten$T$, $T$<h2>Bilderordner</h2>
<p>Deine Profilbilder liegen jetzt in Ordnern. Jeder Ordner hat ein Publikum, und du kannst einen Ordner mit einzelnen Mitgliedern teilen. Dating-Profile nutzen dieselben Ordner. Besucher sehen eine Vorschau mit Wasserzeichen; das Original bleibt bei dir.</p>
<p>Öffentliche Bilder lassen sich mit Glossarbegriffen taggen und für 3 oder 24 Stunden in einem getaggten Ordner teilen.</p>

<h2>Aktionstage</h2>
<p>Jeder Aktionstag hat eine eigene Seite unter <a href="/days">/days</a>, mit seinem Datum in deinem Land und den verknüpften Events und News.</p>

<h2>Kink- und Ausstattungsfilter</h2>
<p>Events und Venues lassen sich nach Ausstattung wie Darkroom, Sling, Sauna, Cruising-Bereich oder Dresscode filtern, und nach Kink. Die ganze Liste steht unter <a href="/kinks">/kinks</a>.</p>

<h2>Sicherere Orte</h2>
<p>Venues und Events in Ländern, die LGBTQ+-Menschen kriminalisieren, sehen nur angemeldete Mitglieder. Für diese Orte speichern wir nur noch die Stadt und halten Strassenadressen aus öffentlichen Abfragen und Exporten heraus.</p>

<h2>Schnellere Seiten</h2>
<p>Die Venue-Liste, Stadtseiten und die Karte laden schneller und brechen bei grossen Städten nicht mehr ab. Chats, Filter und fixierte Leisten bleiben unter der iPhone-Statusleiste.</p>

<h2>Bessere Einträge</h2>
<ul>
<li>Events ohne eigenes Bild zeigen ein Foto der Venue.</li>
<li>Venues und Organisationen können nach Prüfung Fotos von ihrer eigenen Website zeigen.</li>
<li>Porträts in Profilen nennen Fotograf*in und Lizenz.</li>
<li>Die Anmeldung mit Passkey funktioniert im Anmeldedialog wieder.</li>
</ul>$T$),
    ('fr', $T$Nouveautés : décembre 2026$T$, $T$Dossiers de photos, journées de sensibilisation, filtres kink et pages plus rapides$T$, $T$<h2>Dossiers de photos</h2>
<p>Tes photos de profil sont maintenant rangées dans des dossiers. Chaque dossier a un public, et tu peux partager un dossier avec certain·es membres. Les profils de rencontre utilisent les mêmes dossiers. Les visiteur·euses voient un aperçu avec filigrane ; l'original reste chez toi.</p>
<p>Les photos publiques peuvent être taguées avec des termes du glossaire et partagées dans un dossier tagué pendant 3 ou 24 heures.</p>

<h2>Journées de sensibilisation</h2>
<p>Chaque journée de sensibilisation a sa propre page sous <a href="/days">/days</a>, avec sa date dans ton pays et les événements et actualités qui y sont liés.</p>

<h2>Filtres kink et équipements</h2>
<p>Les événements et les lieux peuvent être filtrés par équipement, comme darkroom, sling, sauna, zone de cruising ou dress code, et par kink. La liste complète se trouve sur <a href="/kinks">/kinks</a>.</p>

<h2>Lieux plus sûrs</h2>
<p>Les lieux et événements situés dans des pays qui criminalisent les personnes LGBTQ+ ne sont visibles que par les membres connecté·es. Pour ces lieux, nous n'enregistrons plus que la ville et les adresses restent hors des lectures publiques et des exports.</p>

<h2>Pages plus rapides</h2>
<p>La liste des lieux, les pages de ville et la carte se chargent plus vite et n'expirent plus pour les grandes villes. Les chats, filtres et barres fixes restent sous la barre d'état de l'iPhone.</p>

<h2>De meilleures fiches</h2>
<ul>
<li>Les événements sans image affichent une photo du lieu.</li>
<li>Les lieux et organisations peuvent afficher, après vérification, des photos de leur propre site web.</li>
<li>Les portraits des profils indiquent le ou la photographe et la licence.</li>
<li>La connexion par passkey fonctionne de nouveau dans la fenêtre de connexion.</li>
</ul>$T$),
    ('es', $T$Novedades: diciembre de 2026$T$, $T$Carpetas de fotos, días de concienciación, filtros kink y páginas más rápidas$T$, $T$<h2>Carpetas de fotos</h2>
<p>Tus fotos de perfil ahora están en carpetas. Cada carpeta tiene un público, y puedes compartir una carpeta con miembros concretos. Los perfiles de citas usan las mismas carpetas. Quien visita ve una vista previa con marca de agua; el original se queda contigo.</p>
<p>Las fotos públicas se pueden etiquetar con términos del glosario y compartir en una carpeta etiquetada durante 3 o 24 horas.</p>

<h2>Días de concienciación</h2>
<p>Cada día de concienciación tiene su propia página en <a href="/days">/days</a>, con su fecha en tu país y los eventos y noticias vinculados.</p>

<h2>Filtros kink y de instalaciones</h2>
<p>Los eventos y locales se pueden filtrar por instalaciones como cuarto oscuro, sling, sauna, zona de cruising o código de vestimenta, y por kink. La lista completa está en <a href="/kinks">/kinks</a>.</p>

<h2>Lugares más seguros</h2>
<p>Los locales y eventos en países que criminalizan a las personas LGBTQ+ solo los ven los miembros con sesión iniciada. Para estos lugares solo guardamos la ciudad y dejamos las direcciones fuera de las consultas públicas y las exportaciones.</p>

<h2>Páginas más rápidas</h2>
<p>La lista de locales, las páginas de ciudad y el mapa cargan más rápido y ya no fallan en ciudades grandes. Los chats, filtros y barras fijas quedan debajo de la barra de estado del iPhone.</p>

<h2>Mejores fichas</h2>
<ul>
<li>Los eventos sin imagen propia muestran una foto del local.</li>
<li>Los locales y organizaciones pueden mostrar, tras revisión, fotos de su propia web.</li>
<li>Los retratos de perfiles indican quién hizo la foto y la licencia.</li>
<li>El inicio de sesión con passkey vuelve a funcionar en el diálogo de inicio de sesión.</li>
</ul>$T$),
    ('it', $T$Novità: dicembre 2026$T$, $T$Cartelle di foto, giornate di sensibilizzazione, filtri kink e pagine più veloci$T$, $T$<h2>Cartelle di foto</h2>
<p>Le tue foto profilo ora stanno in cartelle. Ogni cartella ha un pubblico e puoi condividere una cartella con singoli membri. I profili di incontri usano le stesse cartelle. Chi visita vede un'anteprima con filigrana; l'originale resta a te.</p>
<p>Le foto pubbliche si possono taggare con termini del glossario e condividere in una cartella taggata per 3 o 24 ore.</p>

<h2>Giornate di sensibilizzazione</h2>
<p>Ogni giornata di sensibilizzazione ha la sua pagina su <a href="/days">/days</a>, con la data nel tuo paese e gli eventi e le notizie collegati.</p>

<h2>Filtri kink e servizi</h2>
<p>Eventi e locali si possono filtrare per servizi come darkroom, sling, sauna, area cruising o dress code, e per kink. L'elenco completo è su <a href="/kinks">/kinks</a>.</p>

<h2>Luoghi più sicuri</h2>
<p>Locali ed eventi nei paesi che criminalizzano le persone LGBTQ+ sono visibili solo ai membri con accesso. Per questi luoghi salviamo solo la città e teniamo gli indirizzi fuori dalle letture pubbliche e dalle esportazioni.</p>

<h2>Pagine più veloci</h2>
<p>L'elenco dei locali, le pagine delle città e la mappa si caricano più in fretta e non vanno più in timeout nelle grandi città. Chat, filtri e barre fisse restano sotto la barra di stato dell'iPhone.</p>

<h2>Schede migliori</h2>
<ul>
<li>Gli eventi senza immagine propria mostrano una foto del locale.</li>
<li>Locali e organizzazioni possono mostrare, dopo verifica, foto dal proprio sito.</li>
<li>I ritratti nei profili indicano chi ha scattato la foto e la licenza.</li>
<li>L'accesso con passkey funziona di nuovo nella finestra di accesso.</li>
</ul>$T$),
    ('pt', $T$Novidades: dezembro de 2026$T$, $T$Pastas de fotos, dias de conscientização, filtros kink e páginas mais rápidas$T$, $T$<h2>Pastas de fotos</h2>
<p>Suas fotos de perfil agora ficam em pastas. Cada pasta tem um público, e você pode compartilhar uma pasta com membros específicos. Os perfis de encontros usam as mesmas pastas. Visitantes veem uma prévia com marca d'água; o original fica com você.</p>
<p>Fotos públicas podem ser marcadas com termos do glossário e compartilhadas numa pasta marcada por 3 ou 24 horas.</p>

<h2>Dias de conscientização</h2>
<p>Cada dia de conscientização tem sua própria página em <a href="/days">/days</a>, com a data no seu país e os eventos e notícias ligados a ele.</p>

<h2>Filtros kink e de estrutura</h2>
<p>Eventos e locais podem ser filtrados por estrutura, como darkroom, sling, sauna, área de cruising ou dress code, e por kink. A lista completa está em <a href="/kinks">/kinks</a>.</p>

<h2>Lugares mais seguros</h2>
<p>Locais e eventos em países que criminalizam pessoas LGBTQ+ só aparecem para membros conectados. Para esses lugares guardamos apenas a cidade e deixamos endereços fora das leituras públicas e das exportações.</p>

<h2>Páginas mais rápidas</h2>
<p>A lista de locais, as páginas de cidade e o mapa carregam mais rápido e não expiram mais em cidades grandes. Chats, filtros e barras fixas ficam abaixo da barra de status do iPhone.</p>

<h2>Fichas melhores</h2>
<ul>
<li>Eventos sem imagem própria mostram uma foto do local.</li>
<li>Locais e organizações podem mostrar, após revisão, fotos do próprio site.</li>
<li>Retratos de perfis mostram quem fotografou e a licença.</li>
<li>O login com passkey voltou a funcionar na janela de login.</li>
</ul>$T$),
    ('ru', $T$Что нового: декабрь 2026$T$, $T$Папки с фото, памятные дни, кинк-фильтры и более быстрые страницы$T$, $T$<h2>Папки с фото</h2>
<p>Фото профиля теперь хранятся в папках. У каждой папки своя аудитория, и папкой можно поделиться с отдельными участниками. Профили знакомств используют те же папки. Посетители видят превью с водяным знаком, оригинал остаётся у вас.</p>
<p>Публичные фото можно отмечать терминами из глоссария и делиться ими в отмеченной папке на 3 или 24 часа.</p>

<h2>Памятные дни</h2>
<p>У каждого памятного дня есть своя страница в разделе <a href="/days">/days</a>: дата в вашей стране и связанные события и новости.</p>

<h2>Фильтры по кинкам и оснащению</h2>
<p>События и заведения можно фильтровать по оснащению — даркрум, слинг, сауна, зона для круизинга, дресс-код — и по кинкам. Полный список на странице <a href="/kinks">/kinks</a>.</p>

<h2>Безопасность мест</h2>
<p>Заведения и события в странах, где ЛГБТК+ людей преследуют по закону, видны только вошедшим участникам. Для таких мест мы храним только город, а адреса не попадают в публичные запросы и выгрузки.</p>

<h2>Быстрые страницы</h2>
<p>Список заведений, страницы городов и карта загружаются быстрее и больше не обрываются для крупных городов. Чаты, фильтры и закреплённые панели больше не заходят под строку состояния iPhone.</p>

<h2>Лучше карточки</h2>
<ul>
<li>У событий без своей картинки показывается фото заведения.</li>
<li>Заведения и организации после проверки могут показывать фото со своего сайта.</li>
<li>У портретов в профилях указаны автор фото и лицензия.</li>
<li>Вход по ключу доступа (passkey) снова работает в окне входа.</li>
</ul>$T$),
    ('ja', $T$新着情報：2026年12月$T$, $T$写真フォルダ、記念日、キンクフィルター、ページの高速化$T$, $T$<h2>写真フォルダ</h2>
<p>プロフィール写真はフォルダで管理できるようになりました。フォルダごとに公開範囲を設定でき、特定のメンバーとだけ共有することもできます。出会いプロフィールも同じフォルダを使います。訪問者には透かし入りのプレビューが表示され、元の画像はあなただけのものです。</p>
<p>公開写真には用語集のタグを付けられ、タグ付きフォルダで3時間または24時間共有できます。</p>

<h2>記念日・啓発デー</h2>
<p>すべての記念日に <a href="/days">/days</a> の専用ページができました。お住まいの国での日付と、関連するイベントやニュースを確認できます。</p>

<h2>キンク・設備フィルター</h2>
<p>イベントやスポットを、ダークルーム、スリング、サウナ、クルージングエリア、ドレスコードなどの設備や、キンクで絞り込めるようになりました。一覧は <a href="/kinks">/kinks</a> にあります。</p>

<h2>より安全な場所情報</h2>
<p>LGBTQ+ の人々を犯罪とする国のスポットやイベントは、ログインしたメンバーにのみ表示されます。これらの場所については市区町村名のみを保存し、住所は公開データやエクスポートに含めません。</p>

<h2>ページの高速化</h2>
<p>スポット一覧、都市ページ、地図の読み込みが速くなり、大都市でもタイムアウトしなくなりました。チャット、フィルター、固定バーが iPhone のステータスバーに重ならなくなりました。</p>

<h2>掲載情報の改善</h2>
<ul>
<li>画像のないイベントには会場の写真を表示します。</li>
<li>スポットや団体は、審査のうえ自社サイトの写真を表示できます。</li>
<li>プロフィールのポートレートに撮影者とライセンスを表示します。</li>
<li>ログイン画面でパスキーによるログインが再び使えるようになりました。</li>
</ul>$T$),
    ('ko', $T$새로운 소식: 2026년 12월$T$, $T$사진 폴더, 기념일, 킨크 필터, 더 빠른 페이지$T$, $T$<h2>사진 폴더</h2>
<p>프로필 사진을 이제 폴더로 관리합니다. 폴더마다 공개 대상을 정할 수 있고, 특정 회원과만 폴더를 공유할 수도 있습니다. 데이팅 프로필도 같은 폴더를 사용합니다. 방문자는 워터마크가 있는 미리보기를 보고, 원본은 본인만 가집니다.</p>
<p>공개 사진에는 용어집 태그를 달 수 있고, 태그된 폴더로 3시간 또는 24시간 동안 공유할 수 있습니다.</p>

<h2>기념일</h2>
<p>모든 기념일에 <a href="/days">/days</a> 아래 전용 페이지가 생겼습니다. 내 나라에서의 날짜와 연결된 이벤트, 뉴스를 볼 수 있습니다.</p>

<h2>킨크 및 시설 필터</h2>
<p>이벤트와 장소를 다크룸, 슬링, 사우나, 크루징 공간, 드레스 코드 같은 시설과 킨크로 필터링할 수 있습니다. 전체 목록은 <a href="/kinks">/kinks</a>에 있습니다.</p>

<h2>더 안전한 장소 정보</h2>
<p>LGBTQ+를 처벌하는 국가의 장소와 이벤트는 로그인한 회원에게만 보입니다. 이런 장소는 도시만 저장하며, 주소는 공개 조회와 내보내기에서 제외합니다.</p>

<h2>더 빠른 페이지</h2>
<p>장소 목록, 도시 페이지, 지도가 더 빨리 열리고 대도시에서도 시간 초과가 나지 않습니다. 채팅, 필터, 고정 바가 iPhone 상태 표시줄 아래에 표시됩니다.</p>

<h2>더 나은 정보</h2>
<ul>
<li>자체 이미지가 없는 이벤트에는 장소 사진이 표시됩니다.</li>
<li>장소와 단체는 검토를 거쳐 자체 웹사이트의 사진을 보여 줄 수 있습니다.</li>
<li>프로필 인물 사진에 촬영자와 라이선스가 표시됩니다.</li>
<li>로그인 창에서 패스키 로그인이 다시 작동합니다.</li>
</ul>$T$),
    ('zh', $T$最新动态：2026 年 12 月$T$, $T$照片文件夹、纪念日、癖好筛选和更快的页面$T$, $T$<h2>照片文件夹</h2>
<p>你的头像和资料照片现在放在文件夹里。每个文件夹都有可见范围，你也可以只把某个文件夹分享给特定成员。交友资料使用同样的文件夹。访客看到的是带水印的预览，原图只属于你。</p>
<p>公开照片可以加上术语表中的标签，并以带标签的文件夹分享 3 小时或 24 小时。</p>

<h2>纪念日</h2>
<p>每个纪念日都在 <a href="/days">/days</a> 下有自己的页面，显示它在你所在国家的日期以及相关活动和新闻。</p>

<h2>癖好与设施筛选</h2>
<p>活动和场所可以按设施筛选，例如暗房、吊床（sling）、桑拿、巡游区或着装要求，也可以按癖好筛选。完整列表见 <a href="/kinks">/kinks</a>。</p>

<h2>更安全的地点信息</h2>
<p>位于将 LGBTQ+ 人群入罪的国家的场所和活动，只对已登录成员显示。对于这些地点，我们只保存城市，并且不在公开查询和导出中包含街道地址。</p>

<h2>更快的页面</h2>
<p>场所列表、城市页面和地图加载更快，大城市也不再超时。聊天、筛选和固定栏不再被 iPhone 状态栏遮挡。</p>

<h2>更好的条目</h2>
<ul>
<li>没有自己图片的活动会显示场所照片。</li>
<li>场所和组织经审核后可以显示其官网上的照片。</li>
<li>资料中的人像会注明摄影者和许可协议。</li>
<li>登录窗口中的通行密钥登录已恢复正常。</li>
</ul>$T$),
    ('ar', $T$ما الجديد: ديسمبر 2026$T$, $T$مجلدات الصور، أيام التوعية، فلاتر الميول الجنسية، وصفحات أسرع$T$, $T$<h2>مجلدات الصور</h2>
<p>صور ملفك الشخصي أصبحت الآن في مجلدات. لكل مجلد جمهور محدد، ويمكنك مشاركة مجلد مع أعضاء بعينهم. ملفات المواعدة تستخدم المجلدات نفسها. يرى الزوار معاينة بعلامة مائية، وتبقى الصورة الأصلية لك.</p>
<p>يمكن وسم الصور العامة بمصطلحات من المسرد ومشاركتها في مجلد موسوم لمدة 3 أو 24 ساعة.</p>

<h2>أيام التوعية</h2>
<p>لكل يوم توعية صفحة خاصة في <a href="/days">/days</a>، فيها تاريخه في بلدك والفعاليات والأخبار المرتبطة به.</p>

<h2>فلاتر الميول والمرافق</h2>
<p>يمكن تصفية الفعاليات والأماكن حسب المرافق مثل الغرفة المظلمة، والسلينغ، والساونا، ومنطقة الكروزنغ، وقواعد اللباس، وحسب الميول. القائمة الكاملة في <a href="/kinks">/kinks</a>.</p>

<h2>أماكن أكثر أماناً</h2>
<p>الأماكن والفعاليات في الدول التي تجرّم أفراد مجتمع الميم لا يراها إلا الأعضاء المسجّلون دخولهم. لهذه الأماكن نحفظ المدينة فقط، ونُبقي العناوين خارج القراءات العامة والتصدير.</p>

<h2>صفحات أسرع</h2>
<p>قائمة الأماكن وصفحات المدن والخريطة تُحمَّل أسرع ولم تعد تنقطع في المدن الكبيرة. المحادثات والفلاتر والأشرطة الثابتة تبقى أسفل شريط الحالة في iPhone.</p>

<h2>بطاقات أفضل</h2>
<ul>
<li>الفعاليات التي ليس لها صورة تعرض صورة للمكان.</li>
<li>يمكن للأماكن والمنظمات، بعد المراجعة، عرض صور من مواقعها.</li>
<li>تذكر الصور الشخصية في الملفات اسم المصوّر والترخيص.</li>
<li>عاد تسجيل الدخول بمفتاح المرور (passkey) يعمل في نافذة تسجيل الدخول.</li>
</ul>$T$)
) as v(locale, title, subtitle, body_html)
where p.slug = 'whats-new-december-2026'
on conflict (page_id, locale) do nothing;
