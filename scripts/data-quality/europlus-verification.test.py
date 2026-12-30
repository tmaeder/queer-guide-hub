import importlib.util
from pathlib import Path
import sys
import unittest
sys.dont_write_bytecode=True
spec=importlib.util.spec_from_file_location('publish',Path(__file__).with_name('publish-europlus-calendar.py'));p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
m=p.m

class VerificationTests(unittest.TestCase):
    def test_caption_excludes_publication_date(self):
        ev={'meta':{'og:description':'52 likes, 5 comments - organizer on December 22, 2025: "Event on 12.01.2026"'}}
        caption=m.source_caption(ev)
        self.assertEqual(m.explicit_dates(caption),{'2026-01-12'})
        self.assertNotIn('2025',caption)
    def test_instagram_login_is_not_usable_local_evidence(self):
        ev={'url':'https://www.instagram.com/p/abc','status':200,'local_firecrawl':True,'meta':{'og:title':'Log in • Instagram'}}
        self.assertFalse(p.v.usable_local_evidence(ev))
        ev['meta']={'og:description':'52 likes, 5 comments - organizer on December 22, 2025: "Social on 12.01.2026"'}
        self.assertTrue(p.v.usable_local_evidence(ev))
        ev['status']=404
        self.assertFalse(p.v.usable_local_evidence(ev))

    def test_generic_banners_are_not_titles(self):
        self.assertIsNone(m.title_proposal('🚨 SAVE THE DATE 🚨'))
        self.assertIsNone(m.title_proposal('REMINDER!'))

    def test_titles_decode_entities_for_matching(self):
        self.assertEqual(m.name_key('Leather &#038; Fetish'),m.name_key('Leather & Fetish'))
    def test_invalid_dates_are_not_verified(self):
        self.assertEqual(m.explicit_dates('29.02.2027 and 2026-13-01'),set())
    def test_timezone_changes_occurrence_day(self):
        self.assertEqual(m.local_day('2026-03-01T00:30:00Z','America/New_York'),'2026-02-28')
        self.assertEqual(m.local_day('2026-03-01T00:30:00Z','invalid/timezone'),None)
    def test_namesakes_and_different_venues_do_not_merge(self):
        r={'name':'Leather Social','city':'London','country':'GB','start_date':'2026-12-19','venue_id':'a'}
        e={'title':'Leather Social','city':'London','country':'CA','start_date':'2026-12-19T19:00:00Z','timezone':'UTC','venue_id':'a'}
        self.assertEqual(m.match_existing(r,[e]),[])
        e['country']='GB';e['venue_id']='b';self.assertEqual(m.match_existing(r,[e]),[])
    def test_distinct_earlier_meeting_does_not_block_later_social(self):
        existing={'title':'Membership meeting','start_date':'2025-04-12T14:00:00+02:00','end_date':'2025-04-12T17:00:00+02:00'}
        proposed={'name':'Puppy Stammtisch','start_date':'2025-04-12T20:00:00+02:00'}
        self.assertTrue(p.v.separate_occurrences(existing,proposed))
        existing['end_date']=None
        self.assertFalse(p.v.separate_occurrences(existing,proposed))
        existing['end_date']='2025-04-12T21:00:00+02:00'
        self.assertFalse(p.v.separate_occurrences(existing,proposed))
        existing.update(title='Puppy Stammtisch',end_date='2025-04-12T17:00:00+02:00')
        self.assertFalse(p.v.separate_occurrences(existing,proposed))

    def test_lab_closed_days_and_dst(self):
        html='<div itemscope itemtype="http://schema.org/Event"><div itemprop="startDate" content="2027-05-01T22:00:00"></div><div itemprop="name"><a href="https://www.lab-oratory.de/gummi">GUMMI</a></div></div>'
        self.assertEqual(p.v.lab_schedule(html)[0]['start'],'2027-05-01T22:00:00+02:00')
    def test_publication_requires_verified_identity_and_timezone(self):
        item={'verified':True,'kind':'event','staging_id':'11111111-1111-1111-1111-111111111111','normalized':{'name':'Social','city':'London','country':'GB','url':'https://example.org','start_date':'2026-12-19T19:00:00'}}
        with self.assertRaises(ValueError):p.validate(item)
        item['normalized']['start_date']+='Z';p.validate(item)
        item['verified']=False
        with self.assertRaises(ValueError):p.validate(item)
    def test_explicit_community_fields_survive_normalization(self):
        item={'kind':'event','source_id':'x','normalized':{'name':'Community meetup','city':'Dortmund','country':'DE','url':'https://example.org','start_date':'2026-12-25T18:00:00+01:00','method':'verified','event_type':'social','postal_code':'44135','age_restriction':'16+'}}
        result=p.normalized(item,{})
        self.assertEqual(result['event_type'],'social')
        self.assertEqual(result['location']['postal_code'],'44135')
        self.assertEqual(result['age_restriction'],'16+')

    def test_public_description_does_not_republish_caption(self):
        item={'kind':'event','source_id':'x','normalized':{'name':'Social','city':'London','country':'GB','url':'https://example.org','start_date':'2026-12-19T19:00:00Z','description':'LONG ORIGINAL CAPTION','method':'test'}}
        self.assertNotIn('LONG ORIGINAL CAPTION',p.normalized(item,{})['description'])

if __name__=='__main__':unittest.main()
