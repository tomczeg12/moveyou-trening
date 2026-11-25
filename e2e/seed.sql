delete from auth.users where email like '%@moveyou.test';
insert into public.trainers (email, name, is_admin) values
 ('wlasciciel@studio.test','Właściciel Studia', true),
 ('anna@studio.test','Anna Trenerka', false),
 ('bartek@studio.test','Bartek Trener', false);
