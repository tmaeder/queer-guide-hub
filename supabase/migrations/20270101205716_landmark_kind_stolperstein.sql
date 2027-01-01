-- Stolpersteine become landmarks of their own kind, so the /stolpersteine
-- list can select them and the page can label them. One landmark per stone.
alter table public.geo_landmark_profiles drop constraint if exists geo_landmark_profiles_kind_chk;
alter table public.geo_landmark_profiles add constraint geo_landmark_profiles_kind_chk
  check (landmark_kind = any (array['park','beach','monument','memorial','building','viewpoint','landmark','stolperstein','other']));
