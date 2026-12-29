-- Count retained favorites across all seven types. Conversion requires
-- the same signed-in account to take each step in order inside the window.
CREATE OR REPLACE FUNCTION api_private.growth_funnel_summary(p_days integer DEFAULT 30)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  since_at timestamptz;
BEGIN
  IF public.has_role_jwt('admin'::public.app_role) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;
  p_days := greatest(1, least(coalesce(p_days, 30), 365));
  since_at := now() - make_interval(days => p_days);

  RETURN (
    WITH tests AS (
      SELECT user_id FROM public.profiles WHERE is_test_account
    ), saves AS (
      SELECT user_id, min(created_at) AS first_save, count(*) AS items
      FROM public.saved_items s
      WHERE created_at BETWEEN since_at AND now()
        AND NOT EXISTS (SELECT FROM tests t WHERE t.user_id = s.user_id)
      GROUP BY user_id
    ), trips AS (
      SELECT owner_id, created_at FROM public.trips tr
      WHERE created_at BETWEEN since_at AND now()
        AND NOT EXISTS (SELECT FROM tests t WHERE t.user_id = tr.owner_id)
    ), clicks AS (
      SELECT user_id, clicked_at, kind FROM public.affiliate_clicks ac
      WHERE clicked_at BETWEEN since_at AND now()
        AND NOT EXISTS (SELECT FROM tests t WHERE t.user_id = ac.user_id)
    ), converted AS (
      SELECT s.user_id, min(t.created_at) AS first_trip
      FROM saves s JOIN trips t ON t.owner_id = s.user_id AND t.created_at > s.first_save
      GROUP BY s.user_id
    ), totals AS (
      SELECT (SELECT count(*) FROM saves) AS savers,
             (SELECT count(*) FROM converted) AS planners,
             (SELECT count(DISTINCT c.user_id) FROM clicks c JOIN converted p USING (user_id)
               WHERE c.kind = 'click' AND c.clicked_at > p.first_trip) AS clickers,
             count(*) FILTER (WHERE kind = 'click') AS clicks,
             count(*) FILTER (WHERE kind = 'impression') AS impressions
      FROM clicks
    )
    SELECT jsonb_build_object(
      'window_days', p_days, 'generated_at', now(),
      'saves', (SELECT coalesce(sum(items),0) FROM saves),
      'trip_adds', (SELECT count(*) FROM trips), 'trip_adds_source', 'public.trips',
      'booking_clicks', clicks, 'impressions', impressions,
      'savers', savers, 'planners', planners, 'clickers', clickers,
      'save_to_trip_pct', round(100.0 * planners / nullif(savers,0), 1),
      'trip_to_booking_pct', round(100.0 * clickers / nullif(planners,0), 1),
      'affiliate_ctr_pct', round(100.0 * clicks / nullif(impressions,0), 1)
    ) FROM totals
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.umami_dashboard_stats(
  p_days int DEFAULT 7,
  p_device text DEFAULT NULL,
  p_country text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_website_id uuid;
  v_start      timestamptz;
  v_days       int;
  result       jsonb;
BEGIN
  SELECT website_id INTO v_website_id
  FROM umami.website
  WHERE name = 'Queer Guide'
  LIMIT 1;

  IF v_website_id IS NULL THEN
    RAISE EXCEPTION 'Website analytics unavailable';
  END IF;

  v_days := GREATEST(1, LEAST(COALESCE(p_days, 7), 365));
  v_start := now() - make_interval(days => v_days);

  -- Performance beacons can create sessions without any page view.
  -- Keep public views from mixed sessions and bucket by first qualifying view.
  WITH ev AS (
    SELECT e.event_id, e.session_id, e.url_path, e.page_title,
           e.event_name, e.event_type, e.created_at
    FROM umami.website_event e
    JOIN umami.session s ON s.session_id = e.session_id AND s.website_id = e.website_id
    WHERE e.website_id = v_website_id
      AND e.created_at BETWEEN v_start AND now()
      AND e.event_type = 1 AND e.url_path !~ '^/admin(/|$)'
      AND (p_device IS NULL OR s.device = p_device)
      AND (p_country IS NULL OR s.country = p_country)
  ),
  durations AS (
    SELECT session_id, min(created_at) AS first_view,
           EXTRACT(EPOCH FROM max(created_at) - min(created_at)) AS secs,
           count(*) AS pageviews
    FROM ev GROUP BY session_id
  ),
  sess AS (
    SELECT s.session_id, s.browser, s.device, s.screen, s.language,
           s.country, s.distinct_id, d.first_view AS created_at
    FROM durations d JOIN umami.session s USING (session_id)
  ),
  totals AS (
    SELECT
      (SELECT count(*) FROM ev) AS page_views,
      (SELECT count(*) FROM sess) AS sessions,
      (SELECT count(DISTINCT COALESCE(distinct_id, session_id::text)) FROM sess) AS visitors
  ),
  top_pages AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'path', url_path, 'views', views,
             'percentage', CASE WHEN t.page_views > 0
                                THEN round(views * 100.0 / t.page_views)
                                ELSE 0 END
           ) ORDER BY views DESC), '[]'::jsonb) AS j
    FROM (
      SELECT url_path, count(*) AS views
      FROM ev
      GROUP BY url_path
      ORDER BY views DESC
      LIMIT 10
    ) p, totals t
    GROUP BY t.page_views
  ),
  top_browsers AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'browser', browser, 'count', cnt,
             'percentage', CASE WHEN t.sessions > 0
                                THEN round(cnt * 100.0 / t.sessions) ELSE 0 END
           ) ORDER BY cnt DESC), '[]'::jsonb) AS j
    FROM (
      SELECT COALESCE(browser, 'Unknown') AS browser, count(*) AS cnt
      FROM sess GROUP BY 1 ORDER BY cnt DESC LIMIT 5
    ) b, totals t
    GROUP BY t.sessions
  ),
  top_countries AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'country', coalesce(loc.name, c.country), 'count', cnt,
             'latitude', loc.latitude, 'longitude', loc.longitude,
             'percentage', CASE WHEN t.sessions > 0
                                THEN round(cnt * 100.0 / t.sessions) ELSE 0 END
           ) ORDER BY cnt DESC), '[]'::jsonb) AS j
    FROM (
      SELECT trim(country) AS country, count(*) AS cnt
      FROM sess WHERE country IS NOT NULL
      GROUP BY 1 ORDER BY cnt DESC LIMIT 5
    ) c LEFT JOIN public.countries loc ON loc.code = c.country CROSS JOIN totals t
    GROUP BY t.sessions
  ),
  top_devices AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'device', device, 'count', cnt,
             'percentage', CASE WHEN t.sessions > 0
                                THEN round(cnt * 100.0 / t.sessions) ELSE 0 END
           ) ORDER BY cnt DESC), '[]'::jsonb) AS j
    FROM (
      SELECT COALESCE(device, 'desktop') AS device, count(*) AS cnt
      FROM sess GROUP BY 1 ORDER BY cnt DESC LIMIT 5
    ) d, totals t
    GROUP BY t.sessions
  ),
  top_languages AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'language', language, 'count', cnt,
             'percentage', CASE WHEN t.sessions > 0
                                THEN round(cnt * 100.0 / t.sessions) ELSE 0 END
           ) ORDER BY cnt DESC), '[]'::jsonb) AS j
    FROM (
      SELECT language, count(*) AS cnt
      FROM sess WHERE language IS NOT NULL
      GROUP BY 1 ORDER BY cnt DESC LIMIT 5
    ) l, totals t
    GROUP BY t.sessions
  ),
  top_screens AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'screen', screen, 'count', cnt,
             'percentage', CASE WHEN t.sessions > 0
                                THEN round(cnt * 100.0 / t.sessions) ELSE 0 END
           ) ORDER BY cnt DESC), '[]'::jsonb) AS j
    FROM (
      SELECT screen, count(*) AS cnt
      FROM sess WHERE screen IS NOT NULL
      GROUP BY 1 ORDER BY cnt DESC LIMIT 5
    ) sc, totals t
    GROUP BY t.sessions
  ),
  hourly AS (
    SELECT jsonb_agg(jsonb_build_object(
             'hour', lpad(h::text, 2, '0') || ':00',
             'views', COALESCE(hv.views, 0),
             'sessions', COALESCE(hs.sessions, 0)
           ) ORDER BY h) AS j
    FROM generate_series(0, 23) h
    LEFT JOIN (
      SELECT EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC')::int AS h, count(*) AS views
      FROM ev GROUP BY 1
    ) hv USING (h)
    LEFT JOIN (
      SELECT EXTRACT(HOUR FROM created_at AT TIME ZONE 'UTC')::int AS h, count(*) AS sessions
      FROM sess GROUP BY 1
    ) hs USING (h)
  ),
  daily AS (
    SELECT jsonb_agg(jsonb_build_object(
             'date', to_char(day, 'Mon FMDD'),
             'views', COALESCE(dv.views, 0),
             'sessions', COALESCE(ds.sessions, 0),
             'visitors', COALESCE(ds.visitors, 0)
           ) ORDER BY day) AS j
    FROM (
      -- v_days + 1 buckets: the window starts mid-day, so both the partial
      -- first day AND today appear (the old JS version dropped today).
      SELECT ((v_start AT TIME ZONE 'UTC')::date + i) AS day
      FROM generate_series(0, v_days) i
    ) days
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*) AS views
      FROM ev GROUP BY 1
    ) dv USING (day)
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
             count(*) AS sessions,
             count(DISTINCT COALESCE(distinct_id, session_id::text)) AS visitors
      FROM sess GROUP BY 1
    ) ds USING (day)
  ),
  recent AS (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'event_id', e.event_id,
             'url_path', e.url_path,
             'page_title', e.page_title,
             'event_name', e.event_name,
             'event_type', e.event_type,
             'created_at', e.created_at,
             'session', jsonb_build_object(
               'session_id', s.session_id,
               'browser', s.browser,
               'os', s.os,
               'device', s.device,
               'country', trim(s.country),
               'created_at', s.created_at
             )
           ) ORDER BY e.created_at DESC), '[]'::jsonb) AS j
    FROM (
      SELECT * FROM ev ORDER BY created_at DESC LIMIT 20
    ) e
    LEFT JOIN umami.session s ON s.session_id = e.session_id
  ),
  live AS (
    SELECT count(DISTINCT coalesce(s.distinct_id, s.session_id::text)) AS cnt
    FROM ev e JOIN umami.session s ON s.session_id = e.session_id
    WHERE e.created_at >= now() - interval '5 minutes'
  )
  SELECT jsonb_build_object(
    'totalPageViews', t.page_views,
    'windowStart', v_start, 'windowEnd', now(),
    'measuredSessions', (SELECT count(*) FROM durations WHERE secs > 0),
    'totalSessions', t.sessions,
    'uniqueVisitors', t.visitors,
    'avgSessionDuration', COALESCE(
      (SELECT round(avg(secs)) FROM durations WHERE secs > 0), 0),
    'bounceRate', CASE WHEN t.sessions > 0
      THEN round((SELECT count(*) FROM durations WHERE pageviews = 1) * 100.0 / t.sessions)
      ELSE 0 END,
    -- Hourly chart buckets combine every day at the same UTC hour.
    'lastHourViews', (SELECT count(*) FROM ev WHERE created_at >= now() - interval '1 hour'),
    'lastHourSessions', (SELECT count(DISTINCT session_id) FROM ev WHERE created_at >= now() - interval '1 hour'),
    -- COALESCE: the aggregating CTEs yield zero rows (not '[]') when their
    -- source set is empty, and the frontend .map()s these.
    'topPages', COALESCE((SELECT j FROM top_pages), '[]'::jsonb),
    'topBrowsers', COALESCE((SELECT j FROM top_browsers), '[]'::jsonb),
    'topCountries', COALESCE((SELECT j FROM top_countries), '[]'::jsonb),
    'topDevices', COALESCE((SELECT j FROM top_devices), '[]'::jsonb),
    'topLanguages', COALESCE((SELECT j FROM top_languages), '[]'::jsonb),
    'topScreens', COALESCE((SELECT j FROM top_screens), '[]'::jsonb),
    'hourlyData', COALESCE((SELECT j FROM hourly), '[]'::jsonb),
    'dailyData', COALESCE((SELECT j FROM daily), '[]'::jsonb),
    'recentEvents', COALESCE((SELECT j FROM recent), '[]'::jsonb),
    'liveVisitors', (SELECT cnt FROM live)
  ) INTO result
  FROM totals t;

  RETURN result;
END;
$$;

-- Admin data — service_role only (edge fn gates with requireAdmin first).
REVOKE EXECUTE ON FUNCTION public.umami_dashboard_stats(int, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.umami_dashboard_stats(int, text, text) TO service_role;

-- Emit elapsed weeks with zero returns. Future weeks stay blank.
CREATE OR REPLACE FUNCTION api_private.engagement_cohort_retention(p_weeks integer DEFAULT 8)
RETURNS TABLE(cohort_week date, week_offset integer, users bigint, retained bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  this_week date := date_trunc('week', now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF public.has_role_jwt('admin'::public.app_role) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;
  RETURN QUERY
  WITH activity AS (
    SELECT DISTINCT e.user_id, date_trunc('week',e.created_at AT TIME ZONE 'UTC')::date AS wk
    FROM public.user_activity_events e
    WHERE e.user_id IS NOT NULL AND e.created_at <= now()
      AND NOT EXISTS (SELECT FROM public.profiles p WHERE p.user_id = e.user_id AND p.is_test_account)
  ), first_seen AS (
    SELECT a.user_id, min(a.wk) AS first_week FROM activity a GROUP BY a.user_id
  )
  SELECT f.first_week, w.n, count(*), count(a.user_id)
  FROM first_seen f
  CROSS JOIN LATERAL generate_series(0, (this_week - f.first_week) / 7) w(n)
  LEFT JOIN activity a ON a.user_id = f.user_id AND a.wk = f.first_week + 7 * w.n
  WHERE f.first_week > this_week - 7 * greatest(1,least(coalesce(p_weeks,8),52))
  GROUP BY f.first_week, w.n ORDER BY 1,2;
END;
$$;

CREATE OR REPLACE FUNCTION api_private.affiliate_revenue_trend(p_days integer DEFAULT 30, p_bucket text DEFAULT 'day')
RETURNS TABLE(bucket date, clicks bigint, impressions bigint, ctr numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  since_at timestamptz := now() - make_interval(days => greatest(1,least(coalesce(p_days,30),365)));
  unit text := CASE lower(p_bucket) WHEN 'week' THEN 'week' WHEN 'month' THEN 'month' ELSE 'day' END;
BEGIN
  IF public.has_role_jwt('admin'::public.app_role) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden' USING errcode = '42501';
  END IF;
  RETURN QUERY
  WITH totals AS (
    SELECT date_trunc(unit,ac.clicked_at AT TIME ZONE 'UTC') AS period,
           count(*) FILTER (WHERE ac.kind = 'click') AS hits,
           count(*) FILTER (WHERE ac.kind = 'impression') AS shown
    FROM public.affiliate_clicks ac
    WHERE ac.clicked_at BETWEEN since_at AND now()
      AND NOT EXISTS (SELECT FROM public.profiles p WHERE p.user_id = ac.user_id AND p.is_test_account)
    GROUP BY 1
  )
  SELECT d.start_at::date, coalesce(t.hits,0), coalesce(t.shown,0),
         round(100.0 * t.hits / nullif(t.shown,0),1)
  FROM generate_series(date_trunc(unit,since_at AT TIME ZONE 'UTC'),
                       now() AT TIME ZONE 'UTC', ('1 ' || unit)::interval) d(start_at)
  LEFT JOIN totals t ON t.period = d.start_at
  WHERE EXISTS (SELECT FROM totals)
  ORDER BY 1;
END;
$$;
