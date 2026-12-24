#!/bin/zsh
# Store one licensed Envato photo (download_stock_item URL) as a place cover.
# Run from a dir where `supabase link --project-ref xqeacpakadqfxjxjcewc` was done (set S to it).
# Run one at a time: parallel `supabase storage cp` calls fail.
set -e
S=${S:-${0:h}}; T=$1 ID=$2 U=$3 TITLE=$4 AUTH=$5 LIC=$6 URL=$7
f=$S/env/$U.jpg
if [[ ! -s $f ]]; then
  curl -sf -o $f.orig "$URL"
  sips -Z 2000 -s format jpeg -s formatOptions 82 $f.orig --out $f >/dev/null
  rm -f $f.orig
fi
bucket=$([[ $T == countries ]] && echo country-images || ([[ $T == queer_villages ]] && echo village-images || echo city-images))
cd $S/sb && supabase storage cp --linked --experimental $f ss:///$bucket/envato/$U.jpg >/dev/null 2>&1
pub=https://xqeacpakadqfxjxjcewc.supabase.co/storage/v1/object/public/$bucket/envato/$U.jpg
[[ $(curl -s -o /dev/null -w "%{http_code}" $pub) == 200 ]] || { echo "UPLOAD FAILED $U"; exit 1; }
read W H <<<$(sips -g pixelWidth -g pixelHeight $f | awk '/pixel/{printf "%s ",$2}')
python3 - "$T" "$ID" "$U" "$TITLE" "$AUTH" "$LIC" "$pub" "$W" "$H" > $S/env/$U.sql <<'PY'
import sys,json,datetime
t,i,u,title,auth,lic,pub,w,h=sys.argv[1:]
at=datetime.datetime.now(datetime.UTC).isoformat()
page=f'https://app.envato.com/photos/{u}'
meta={'source':'envato','source_id':u,'thumbnail':pub,'alt':title,'photographer':auth,'photographer_url':page,'license':'Envato Elements (project: queer.guide)','license_id':lic,'width':int(w),'height':int(h),'stored_locally':True,'has_queer_content':False,'photo_verification':{'method':'envato_title_names_place_viewed','actor':'backfill-place-photos','at':at}}
prov={'source':'envato','source_url':page,'source_identity':f'envato:{u}','license':'Envato Elements','retrieved_at':at,'confidence':0.9}
q=lambda s:"'"+s.replace("'","''")+"'"
print(f"update public.{t} set image_url = {q(pub)}, image_metadata = coalesce(image_metadata,'{{}}'::jsonb) || {q(json.dumps(meta))}::jsonb, field_provenance = coalesce(field_provenance,'{{}}'::jsonb) || jsonb_build_object('image_url', {q(json.dumps(prov))}::jsonb) where id = {q(i)} and image_url is null;")
PY
supabase db query --linked -f $S/env/$U.sql >/dev/null 2>&1 && echo "OK $T $ID $U"
