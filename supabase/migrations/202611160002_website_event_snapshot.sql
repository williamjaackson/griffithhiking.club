-- One-time copy of the eight published main-website events, 2026-11-16.
-- No runtime CMS connection; the public website remains on Sanity.
insert into public.events(id,title,start_date,end_date,place,detail,kind,difficulty,apply_url,published) values
('aabb7a60-dafb-5780-a1bf-f586e2cfaac0','Annual General Meeting','2026-09-30',null,'Gold Coast Campus, ROOM TBD','Where we elect/re-elect executive members for the club','social',null,'https://au.cglink.me/2ip/s2543',true),
('aa03c2f8-9a00-59f7-8192-da299532ea06','Camping Trip','2026-10-23','2026-10-25','Weekend away','Three days','trip','moderate',null,true),
('0355e9b4-6e50-559c-aa07-b099fa7fea03','Morans Falls','2026-09-19',null,'Lamington National Park','Sunset hike','hike','easy',null,true),
('b5a3f947-d04d-5eae-aea6-cfcc879146e5','Mt Maroon Caves','2026-08-02',null,'Mount Barney National Park','Birthday bash','hike','hard','https://docs.google.com/forms/d/e/1FAIpQLScQljE78GW9Er3azWiH4Xy7yOeEl9Vb3-mlSWYcZQpW_JUDag/viewform',true),
('e1a6542c-3a2b-53a5-ad8c-50ea07862447','Northbrook Gorges','2026-09-26',null,'D’Aguilar National Park','Water walk','hike','easy-moderate','https://docs.google.com/forms/d/e/1FAIpQLSeRBcmrH25XNiGYTl7FbS3zZ8p46TynZmCYCHP3f4i4y8Wn5Q/viewform',true),
('3250fd2c-1253-5aa1-802d-922585211754','Pats Bluff & Python Rock','2026-07-18',null,'Lamington National Park','Sunset hike','hike',null,null,true),
('c0bfd295-97f8-52ea-bbed-6d7243d637e7','Social Event','2026-10-10',null,'Gold Coast','Club social','social',null,null,true),
('9113d158-9928-5824-8653-d18f1c13ecf5','Yul-Yan-Man Track','2026-08-23',null,'Glass House Mountains','Full day','hike','moderate-hard',null,true)
on conflict (id) do nothing;
