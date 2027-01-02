-- Chạy một lần trong SQL Editor của một dự án Supabase mới.
begin;
create schema if not exists mb;
revoke all on schema mb from public, anon, authenticated;
create table mb.teachers (id uuid primary key references auth.users on delete cascade, is_owner boolean not null default false);
create table mb.exams (
 revision bigint not null default 1,
 code text primary key default upper(left(replace(gen_random_uuid()::text,'-',''),10)),
 title text not null check(length(title) between 1 and 100),
 class_name text not null check(length(class_name)<=24),
 seconds int not null check(seconds between 30 and 3600),
 passage text not null check(length(passage) between 1 and 5000),
 active boolean not null default true,
 created timestamptz not null default now()
);
create table mb.entries (
 ticket uuid primary key default gen_random_uuid(),
 code text not null references mb.exams on delete cascade,
 student text not null check(student ~ '^[A-Z0-9_.-]{1,32}$'),
 fullname text not null check(length(fullname) between 1 and 100),
 class_name text not null check(length(class_name) between 1 and 24),
 started timestamptz not null default clock_timestamp(),
 result jsonb,
 unique(code,student)
);
alter table mb.teachers enable row level security;
alter table mb.exams enable row level security;
alter table mb.entries enable row level security;
revoke all on all tables in schema mb from public,anon,authenticated;

create function mb.mb_room(room text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('title',title,'seconds',seconds,'class_name',class_name,'code',code)
 from mb.exams where code=room and active
$$;
create function mb.mb_start(room text, sid text, pupil text, grade text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e mb.exams; t uuid;
begin
 select * into e from mb.exams where code=room and active for share;
 if not found then raise exception 'Phòng thi đã đóng hoặc mã chưa đúng.'; end if;
 if e.class_name<>'' and e.class_name<>upper(btrim(grade)) then
  raise exception 'Lớp chưa khớp với phòng thi.';
 end if;
 insert into mb.entries(code,student,fullname,class_name)
 values(room,upper(btrim(sid)),btrim(pupil),upper(btrim(grade))) returning ticket into t;
 return jsonb_build_object('ticket',t,'passage',e.passage,'seconds',e.seconds,'title',e.title);
exception when unique_violation then raise exception 'Mã HS đã có lượt thi. Hãy báo giáo viên để được hỗ trợ.';
end $$;
create function mb.mb_submit(token uuid, answer text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b mb.entries; e mb.exams; elapsed numeric; n int; hits int; r jsonb; submitted timestamptz:=clock_timestamp();
begin
 select * into b from mb.entries where ticket=token for update;
 if not found then raise exception 'Lượt thi không tồn tại.'; end if;
 if b.result is not null then return b.result; end if;
 select * into e from mb.exams where code=b.code;
 elapsed:=greatest(1,extract(epoch from submitted-b.started));
 if elapsed>e.seconds+12 then raise exception 'Quá hạn nộp bài. Vui lòng báo giáo viên.'; end if;
 elapsed:=least(e.seconds,elapsed);
 if answer is null or length(answer)>20000 then raise exception 'Bài gõ không hợp lệ.'; end if;
 answer:=normalize(replace(answer,E'\r\n',E'\n'),NFC);
 n:=length(answer);
 if n>length(e.passage) then raise exception 'Bài gõ vượt chiều dài đề.'; end if;
 select count(*) into hits from unnest(string_to_array(answer,null),string_to_array(e.passage,null)) as z(v,w) where z.v=z.w;
 r:=jsonb_build_object('correct',hits,'typed',n,'total',length(e.passage),'elapsed',round(elapsed,1),
  'accuracy',round(hits*100.0/greatest(n,1),1),'speed',round(hits*60.0/elapsed,1),'submitted',submitted);
 update mb.entries set result=r where ticket=token;
 return r;
end $$;
grant usage on schema mb to anon,authenticated;
revoke all on all functions in schema mb from public,anon,authenticated;
grant execute on function mb.mb_room(text),mb.mb_start(text,text,text,text),mb.mb_submit(uuid,text) to anon,authenticated;
create function public.mb_room(room text) returns jsonb
language sql stable security invoker set search_path='' as $$select mb.mb_room(room)$$;
create function public.mb_start(room text, sid text, pupil text, grade text) returns jsonb
language sql security invoker set search_path='' as $$select mb.mb_start(room,sid,pupil,grade)$$;
create function public.mb_submit(token uuid, answer text) returns jsonb
language sql security invoker set search_path='' as $$select mb.mb_submit(token,answer)$$;
revoke all on function public.mb_room(text),public.mb_start(text,text,text,text),public.mb_submit(uuid,text) from public;
grant execute on function public.mb_room(text),public.mb_start(text,text,text,text),public.mb_submit(uuid,text) to anon,authenticated;
notify pgrst,'reload schema';
alter table mb.exams add column archived boolean not null default false;
alter table mb.entries add column retry boolean not null default false, add column history jsonb not null default '[]'::jsonb;
create or replace function mb.mb_start(room text, sid text, pupil text, grade text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e mb.exams; t uuid;
begin
 select * into e from mb.exams where code=room and active for share;
 if not found then raise exception 'Phòng thi đã đóng hoặc mã chưa đúng.'; end if;
 if e.class_name<>'' and e.class_name<>upper(btrim(grade)) then
  raise exception 'Lớp chưa khớp với phòng thi.';
 end if;
 insert into mb.entries(code,student,fullname,class_name)
 values(room,upper(btrim(sid)),btrim(pupil),upper(btrim(grade)))
 on conflict(code,student) do update set
 history = mb.entries.history || jsonb_build_array(to_jsonb(mb.entries.*)-'history'-'ticket'-'retry'),
 fullname=excluded.fullname, class_name=excluded.class_name,
 started=clock_timestamp(), ticket=excluded.ticket, result=null, retry=false
 where mb.entries.retry
 returning ticket into t;
 if t is null then raise exception 'Mã HS đã có lượt thi. Hãy báo giáo viên để được hỗ trợ.'; end if;
 return jsonb_build_object('ticket',t,'passage',e.passage,'seconds',e.seconds,'title',e.title);
exception when unique_violation then raise exception 'Mã HS đã có lượt thi. Hãy báo giáo viên để được hỗ trợ.';
end $$;
create function mb.mb_admin(op text, data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare e mb.exams; manager boolean; out_data jsonb; k text := data->>'code';
begin
 select is_owner or delegated_admin into manager from mb.teachers where id=auth.uid() and enabled for share;
 if not found then
  raise exception 'Tài khoản chưa được cấp quyền quản trị.';
 end if;
 if op='list' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created desc),'[]'::jsonb) into out_data
  from (select a.*,(select count(*) from mb.entries b where b.code=a.code) as total,
   (select count(b.result) from mb.entries b where b.code=a.code) as done from mb.exams a
   where manager or a.created_by=auth.uid()) x;
  return out_data;
 end if;
 if op='save' and k is null then
  insert into mb.exams(created_by,title,class_name,seconds,passage)
   values(auth.uid(),btrim(data->>'title'),upper(btrim(data->>'class_name')),(data->>'seconds')::int,normalize(btrim(data->>'passage'),NFC))
   returning * into e;
  return to_jsonb(e);
 end if;
 select * into e from mb.exams a where a.code=k and (manager or a.created_by=auth.uid()) for update;
 if not found then raise exception 'Không tìm thấy phần thi.'; end if;
 if op in ('save','toggle','archive') and data->>'revision' is distinct from e.revision::text then
  raise exception 'Phòng thi đã thay đổi. Hãy làm mới danh sách và kiểm tra lại trước khi lưu.';
 end if;
 case op
 when 'save' then
  if exists(select 1 from mb.entries b where b.code=k) then
   raise exception 'Đã có học sinh vào thi. Hãy tạo bản sao để sửa đề.';
  end if;
  update mb.exams set revision=revision+1,title=btrim(data->>'title'),class_name=upper(btrim(data->>'class_name')),
   seconds=(data->>'seconds')::int,passage=normalize(btrim(data->>'passage'),NFC)
   where code=k returning * into e;
 when 'toggle' then
  update mb.exams set revision=revision+1,archived=false, active=(data->>'active')::boolean where code=k returning * into e;
 when 'results' then
  select coalesce(jsonb_agg(case when manager then to_jsonb(b)-'ticket' else
    (to_jsonb(b)-'ticket'-'student'-'history') || jsonb_build_object('student',b.result_ref,'history',
     (select coalesce(jsonb_agg((h-'student')||jsonb_build_object('student',b.result_ref)),'[]')
       from jsonb_array_elements(b.history) h)) end order by b.started desc),'[]'::jsonb)
   into out_data from mb.entries b where b.code=k;
  return out_data;
 when 'reset' then
  update mb.entries set retry=true where code=k and (case when manager then student else result_ref end)=data->>'student' and started=(data->>'started')::timestamptz;
  if not found then raise exception 'Hãy làm mới để kiểm tra lượt thi hiện tại.'; end if;
 when 'archive' then
  if e.active then raise exception 'Hãy đóng phòng trước khi lưu trữ.'; end if;
  update mb.exams set revision=revision+1,archived=coalesce((data->>'archived')::boolean,true) where code=k returning * into e;
 else raise exception 'Yêu cầu không hợp lệ.';
 end case;
 return to_jsonb(e);
end $$;
revoke all on function mb.mb_admin(text,jsonb) from public,anon,authenticated;
grant execute on function mb.mb_admin(text,jsonb) to authenticated;
create function public.mb_admin(op text, data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$select mb.mb_admin(op,data)$$;
revoke all on function public.mb_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.mb_admin(text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- Danh sách học sinh do quản trị viên quản lý. Không lấy dữ liệu tự khai từ các bài thi.
create table mb.students (
 student text primary key check(student ~ '^FBN[0-9]{5}$'),
 fullname text not null check(length(fullname) between 1 and 100),
 class_name text not null check(length(class_name) between 1 and 24),
 active boolean not null default true,
 local_id uuid not null default gen_random_uuid(),
 last_login timestamptz,
 logins integer not null default 0
);
alter table mb.students enable row level security;
revoke all on mb.students from public,anon,authenticated;

create function mb.student_match(s mb.students, pupil text, grade text)
returns boolean language sql immutable security invoker set search_path='' as $$
 select s.active and lower(s.fullname)=lower(normalize(btrim(pupil),NFC))
  and s.class_name=upper(normalize(btrim(grade),NFC))
$$;

-- An enrolled ID must match the roster even when using a direct room link.
-- The trigger runs inside mb_start, which already has the required privileges.
create function mb.check_entry_student() returns trigger
language plpgsql security invoker set search_path='' as $$
declare s mb.students;
begin
 select * into s from mb.students where student=new.student;
 if not found or mb.student_match(s,new.fullname,new.class_name) is not true then
  raise exception 'Thông tin chưa khớp hoặc tài khoản đã khóa. Hãy liên hệ giáo viên.';
 end if;
 return new;
end $$;
create trigger check_student before insert on mb.entries
 for each row execute function mb.check_entry_student();

-- Returns only a browser storage namespace, never an authorization token or a roster row.
create function mb.student_login(sid text,pupil text,grade text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare storage_id uuid;
begin
 if length(sid)<=32 and length(pupil)<=100 and length(grade)<=24 then
  update mb.students as s set last_login=clock_timestamp(),logins=s.logins+1
   where s.student=upper(btrim(sid)) and mb.student_match(s,pupil,grade)
   returning local_id into storage_id;
 end if;
 if storage_id is null then
  raise exception 'Thông tin chưa khớp hoặc tài khoản đã khóa. Hãy liên hệ giáo viên.';
 end if;
 return jsonb_build_object('local_id',storage_id);
end $$;

create table mb.legacy_ids (original text primary key, replacement text unique not null);
alter table mb.legacy_ids enable row level security;
revoke all on mb.legacy_ids from public,anon,authenticated;

create function mb.roster(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare manager boolean; row_data jsonb; sid text; pupil text; grade text; roster jsonb;
begin
 select is_owner or delegated_admin into manager from mb.teachers where id=auth.uid() and enabled for share;
 if not found then
  raise exception 'Tài khoản chưa được cấp quyền quản trị.';
 end if;
 if not manager then
  if op is distinct from 'list' then raise exception 'Chỉ quản trị viên được sửa danh sách học sinh.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('student',c.student_ref,'fullname',s.fullname,
    'class_name',s.class_name,'active',s.active) order by s.class_name,s.fullname),'[]')
   from mb.connections c join mb.students s using(student) where c.teacher=auth.uid() and c.grade=s.class_name);
 end if;
 if op in ('add','edit') then
  if jsonb_typeof(data->'rows') is distinct from 'array' or
     jsonb_array_length(data->'rows') not between 1 and (case when op='edit' then 1 else 500 end) then
   raise exception 'Số dòng không hợp lệ.';
  end if;
  for row_data in select value from jsonb_array_elements(data->'rows') loop
   sid:=upper(btrim(row_data->>'student'));
   pupil:=normalize(btrim(regexp_replace(row_data->>'fullname','[[:space:]]+',' ','g')),NFC);
   grade:=upper(normalize(btrim(regexp_replace(row_data->>'class_name','[[:space:]]+',' ','g')),NFC));
   if (sid ~ '^FBN[0-9]{5}$' and length(pupil) between 1 and 100 and length(grade) between 1 and 24) is not true then
    raise exception 'Kiểm tra mã FBN gồm 5 chữ số, họ tên và lớp.';
   end if;
   if op='add' then
    insert into mb.students(student,fullname,class_name) values(sid,pupil,grade);
   else
    update mb.students set fullname=pupil,class_name=grade where student=sid;
    if not found then raise exception 'Không tìm thấy học sinh.'; end if;
   end if;
  end loop;
 elsif op='status' then
  update mb.students set active=(data->>'active')::boolean
   where student=data->>'student' and jsonb_typeof(data->'active')='boolean';
  if not found then raise exception 'Không thể đổi trạng thái.'; end if;
 elsif op is distinct from 'list' then
  raise exception 'Yêu cầu không hợp lệ.';
 end if;
 select coalesce(jsonb_agg(to_jsonb(r) order by class_name,student),'[]'::jsonb) into roster
 from (select student,fullname,class_name,active,last_login,logins,
  exists(select from mb.legacy_ids where replacement=student) as changed_code from mb.students) r;
 return roster;
exception when unique_violation then
 raise exception 'Mã % bị trùng. Chưa thêm dòng nào.',sid;
end $$;

create function public.mb_student_login(sid text,pupil text,grade text) returns jsonb
language sql security invoker set search_path='' as $$select mb.student_login(sid,pupil,grade)$$;
create function public.mb_roster(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.roster(op,data)$$;
revoke all on function mb.student_match(mb.students,text,text),mb.check_entry_student(),
 mb.student_login(text,text,text),public.mb_student_login(text,text,text),
 mb.roster(text,jsonb),public.mb_roster(text,jsonb) from public,anon,authenticated;
grant execute on function mb.student_login(text,text,text),public.mb_student_login(text,text,text) to anon;
grant execute on function mb.roster(text,jsonb),public.mb_roster(text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- Thi đấu. The login ticket stays in memory and is separate from the local practice ID.
create table mb.arena_sessions (
 student text primary key references mb.students(student), token uuid not null unique default gen_random_uuid(),
 expires timestamptz not null default now()+interval '8 hours'
);
create table mb.cups (
 id uuid primary key default gen_random_uuid(), title text not null check(length(title) between 1 and 100),
 seconds int not null check(seconds between 30 and 600), pools int not null check(pools between 1 and 12),
 passages text[] not null, stage int not null default 1, finished boolean not null default false,
 created timestamptz not null default now()
);
create table mb.competitors (
 cup uuid references mb.cups(id), seed int, student text not null references mb.students(student),
 pool int not null, primary key(cup,seed), unique(student,cup)
);
-- Each pair has two mirrored turns. The answer text is never stored.
create table mb.turns (
 cup uuid, stage int, player int, opponent int, started timestamptz, hits int, mistakes int, ms int,
 absent boolean not null default false, primary key(cup,stage,player,opponent),
 foreign key(cup,player) references mb.competitors(cup,seed),
 foreign key(cup,opponent) references mb.competitors(cup,seed), check(player<>opponent)
);
alter table mb.arena_sessions enable row level security;
alter table mb.cups enable row level security;
alter table mb.competitors enable row level security;
alter table mb.turns enable row level security;
revoke all on mb.arena_sessions,mb.cups,mb.competitors,mb.turns from public,anon,authenticated;

create or replace function mb.student_login(sid text,pupil text,grade text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare storage_id uuid; ticket uuid;
begin
 if length(sid)<=32 and length(pupil)<=100 and length(grade)<=24 then
  update mb.students as s set last_login=clock_timestamp(),logins=s.logins+1
   where s.student=upper(btrim(sid)) and mb.student_match(s,pupil,grade)
   returning local_id into storage_id;
 end if;
 if storage_id is null then
  raise exception 'Thông tin chưa khớp hoặc tài khoản đã khóa. Hãy liên hệ giáo viên.';
 end if;
 insert into mb.arena_sessions(student) values(upper(btrim(sid)))
 on conflict(student) do update set token=excluded.token, expires=excluded.expires returning token into ticket;
 return jsonb_build_object('local_id',storage_id,'arena_token',ticket);
end $$;
create function mb.invalidate_arena() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 delete from mb.arena_sessions where student=new.student;
 return new;
end $$;
create trigger student_changed after update of active,fullname,class_name on mb.students
 for each row execute function mb.invalidate_arena();

-- A win is decided by more correct characters, fewer mistakes, then less time.
create function mb.cup_scores(cid uuid)
returns table(stage int,player int,opponent int,started timestamptz,hits int,mistakes int,ms int,absent boolean,pts int)
language sql stable security invoker set search_path='' as $$
 select a.stage,a.player,a.opponent,a.started,a.hits,a.mistakes,a.ms,a.absent,
 case when a.hits is null or b.hits is null then null
      when a.absent then 0 when b.absent then 3
      when (a.hits,-a.mistakes,-a.ms)>(b.hits,-b.mistakes,-b.ms) then 3
      when (a.hits,-a.mistakes,-a.ms)=(b.hits,-b.mistakes,-b.ms) then 1 else 0 end
 from mb.turns a join mb.turns b on b.cup=a.cup and b.stage=a.stage and b.player=a.opponent and b.opponent=a.player
 where a.cup=cid
$$;
create function mb.cup_table(cid uuid)
returns table(stage int,pool int,player int,played bigint,wins bigint,draws bigint,pts bigint,hits bigint,mistakes bigint,ms bigint,valid bigint,pos bigint)
language sql stable security invoker set search_path='' as $$
 with totals as (
 select t.stage,case when t.stage=1 then c.pool else 0 end pool,t.player,
 count(t.pts) played,count(*) filter(where t.pts=3) wins,count(*) filter(where t.pts=1) draws,
 coalesce(sum(t.pts),0) pts,coalesce(sum(t.hits),0) hits,coalesce(sum(t.mistakes),0) mistakes,
 coalesce(sum(t.ms),0) ms,count(*) filter(where not t.absent and t.hits is not null) valid
 from mb.cup_scores(cid) t join mb.competitors c on c.cup=cid and c.seed=t.player
 group by 1,2,3)
 select x.*,row_number() over(partition by x.stage,x.pool order by (x.valid>0) desc,x.pts desc,x.hits desc,x.mistakes,x.ms,x.player)
 from totals x
$$;

create function mb.cup_advance(cid uuid,close_round boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare c mb.cups;
begin
 select * into c from mb.cups where id=cid for update;
 if c.finished then return; end if;
 update mb.turns set absent=true,hits=0,mistakes=0,ms=c.seconds*1000
 where cup=cid and stage=c.stage and hits is null and
 (started+make_interval(secs=>c.seconds+10)<clock_timestamp() or (close_round and started is null));
 if exists(select from mb.turns where cup=cid and stage=c.stage and hits is null) then
  if close_round then raise exception 'Còn học sinh đang gõ. Hãy đợi hết giờ rồi chốt vòng.'; end if;
  return;
 end if;
 if c.stage=1 and c.pools>1 then
  with leaders as (select player from mb.cup_table(cid) where stage=1 and pos=1 and valid>0)
  insert into mb.turns(cup,stage,player,opponent)
   select cid,2,a.player,b.player from leaders a cross join leaders b where a.player<>b.player;
  if found then
   update mb.cups set stage=2 where id=cid;
   return;
  end if;
 end if;
 update mb.cups set finished=true where id=cid;
end $$;

create function mb.arena(op text,data jsonb,teacher boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 manager boolean; sid text; me int; rival int; phase int; c mb.cups; t mb.turns; cid uuid; ticket uuid;
 n int; groups_n int; samples text[]; passage text; answer text; correct int;
 elapsed int; remaining numeric; revision int; result jsonb; stats jsonb; schedule jsonb; players jsonb;
begin
 if teacher is true then
  select is_owner or delegated_admin into manager from mb.teachers where id=auth.uid() and enabled for share;
  if not found then raise exception 'Cần quyền giáo viên.'; end if;
 else
  teacher:=false;
  ticket:=(data->>'token')::uuid;
  select s.student into sid from mb.arena_sessions a join mb.students s using(student)
   where a.token=ticket and a.expires>now() and s.active;
  if sid is null then raise exception 'Phiên thi đấu đã hết. Hãy đăng nhập lại ở mục Học sinh.'; end if;
  if op='logout' then delete from mb.arena_sessions where token=ticket; return '{}'::jsonb; end if;
 end if;
 if op='list' then
  select coalesce(jsonb_agg(to_jsonb(z) order by z.created desc),'[]'::jsonb) into result from (
   select x.id,x.title,x.created,x.pools,x.stage,x.seconds,x.finished,
    (select count(*) from mb.competitors where cup=x.id) as total
   from mb.cups x where (teacher and (manager or x.created_by=auth.uid()))
    or (not teacher and exists(select from mb.competitors where cup=x.id and student=sid))
  ) z;
  return result;
 end if;
 if op='create' and teacher then
  n:=jsonb_array_length(data->'students');
  groups_n:=(data->>'pools')::int;
  if (n between 2 and 96 and groups_n between 1 and least(12,n/2) and n<=groups_n*12) is not true then
   raise exception 'Chọn 2–96 học sinh, mỗi bảng từ 2 đến 12 em.';
  end if;
  select array_agg(normalize(btrim(value),NFC) order by ord) into samples
   from jsonb_array_elements_text(data->'passages') with ordinality as a(value,ord);
  if coalesce(cardinality(samples),0) not between 1 and 30 or
   exists(select from unnest(samples) x where x is null or length(x) not between 1 and 5000)
   then raise exception 'Hãy kiểm tra văn bản thi đấu.'; end if;
  insert into mb.cups(created_by,title,seconds,pools,passages)
   values(auth.uid(),btrim(data->>'title'),(data->>'seconds')::int,groups_n,samples) returning * into c;
  insert into mb.competitors(cup,seed,student,pool)
   select c.id,k,student,1+(k-1)%groups_n from (
    select row_number() over(order by random())::int k,student from mb.students
    where active and (case when manager then student else mb.member_ref(auth.uid(),student,class_name) end) in (select jsonb_array_elements_text(data->'students'))
   ) q;
  if (select count(*) from mb.competitors where cup=c.id)<>n then raise exception 'Danh sách đã đổi. Hãy chọn lại.'; end if;
  insert into mb.turns(cup,stage,player,opponent)
   select c.id,1,a.seed,b.seed from mb.competitors a join mb.competitors b
   on b.cup=a.cup and a.pool=b.pool and a.seed<>b.seed where a.cup=c.id;
  return jsonb_build_object('id',c.id);
 end if;
 cid:=(data->>'id')::uuid;
 select seed into me from mb.competitors where cup=cid and student=sid;
 if not teacher and me is null then raise exception 'Em không có tên trong giải này.'; end if;
 select * into c from mb.cups where id=cid;
 if not found then raise exception 'Không tìm thấy giải.'; end if;
 if teacher and not manager and c.created_by is distinct from auth.uid() then raise exception 'Không có quyền quản lý giải này.'; end if;
 if op='delete' and not teacher then raise exception 'Học sinh không có quyền xóa giải.'; end if;
 if op in ('start','submit','close','delete') then
  select * into c from mb.cups where id=cid for update;
  if not found then raise exception 'Không tìm thấy giải. Hãy làm mới danh sách.'; end if;
  if op='delete' then
   if not c.finished then raise exception 'Chỉ được xóa giải đã kết thúc.'; end if;
   -- Remove just this cup and its dependent records in one transaction.
   delete from mb.turns where cup=cid;
   delete from mb.competitors where cup=cid;
   delete from mb.cups where id=cid;
   return jsonb_build_object('deleted',cid);
  end if;
  phase:=(data->>'stage')::int;
  if op='close' and teacher then
   if c.finished or phase is distinct from c.stage then raise exception 'Vòng đã thay đổi. Hãy làm mới.'; end if;
   perform mb.cup_advance(cid,true);
   return '{}'::jsonb;
  end if;
  if teacher or op='close' then raise exception 'Không có quyền thao tác.'; end if;
  rival:=(data->>'opponent')::int;
  select * into t from mb.turns where cup=cid and stage=phase and player=me and opponent=rival;
  if not found then raise exception 'Trận đấu không hợp lệ.'; end if;
  if op='submit' and t.hits is not null then return to_jsonb(t); end if;
  if c.finished or phase<>c.stage or t.hits is not null then raise exception 'Trận đã kết thúc.'; end if;
  passage:=c.passages[1+(me+rival+phase-3)%cardinality(c.passages)];
  if op='start' then
   if exists(select from mb.turns where cup=cid and stage=phase and player=me and opponent<>rival and started is not null and hits is null)
    then raise exception 'Hãy hoàn thành trận đang gõ hoặc làm mới bảng đấu.'; end if;
   if t.started is null then
    update mb.turns set started=clock_timestamp() where cup=cid and stage=phase and player=me and opponent=rival returning * into t;
   end if;
   remaining:=c.seconds-extract(epoch from clock_timestamp()-t.started);
   if remaining<=0 then raise exception 'Đã hết giờ. Hãy làm mới bảng đấu.'; end if;
   return jsonb_build_object('passage',passage,'seconds',remaining);
  end if;
  if t.started is null then raise exception 'Chưa bắt đầu lượt đấu.'; end if;
  elapsed:=greatest(1,round(extract(epoch from clock_timestamp()-t.started)*1000)::int);
  answer:=normalize(replace(data->>'answer',E'\r\n',E'\n'),NFC);
  if answer is null or length(answer)>length(passage) then raise exception 'Bài gõ không hợp lệ.'; end if;
  select count(*) into correct from unnest(string_to_array(answer,null),string_to_array(passage,null)) as z(v,w) where v=w;
  update mb.turns set absent=(elapsed>(c.seconds+10)*1000 or length(answer)=0),
    hits=case when elapsed>(c.seconds+10)*1000 then 0 else correct end,
    mistakes=case when elapsed>(c.seconds+10)*1000 then 0 else length(answer)-correct end,
    ms=case when length(answer)=0 then c.seconds*1000 else least(elapsed,c.seconds*1000) end
   where cup=cid and stage=phase and player=me and opponent=rival returning * into t;
  perform mb.cup_advance(cid,false);
  return to_jsonb(t);
 end if;
 if op is distinct from 'view' then raise exception 'Yêu cầu không hợp lệ.'; end if;
 if not c.finished and exists(select from mb.turns where cup=cid and stage=c.stage and hits is null
   and started+make_interval(secs=>c.seconds+10)<clock_timestamp()) then
   perform mb.cup_advance(cid,false);
 end if;
 select * into c from mb.cups where id=cid;
 -- Starts and results only accumulate. Avoid returning a large schedule on unchanged polls.
 select count(started)+count(hits) into revision from mb.turns where cup=cid;
 if data->>'revision'=revision::text and not c.finished then
  return jsonb_build_object('unchanged',true);
 end if;
 select jsonb_agg(jsonb_build_object('seed',a.seed,'pool',a.pool,'name',
  case when (teacher and (manager or mb.member_ref(auth.uid(),s.student,s.class_name) is not null)) or a.seed=me then s.fullname else regexp_replace(s.fullname,'^.* ','')||' #'||a.seed end,
  'student',case when teacher and manager then s.student when teacher then coalesce(mb.member_ref(auth.uid(),s.student,s.class_name),'Đã rời lớp') end,
  'class_name',case when teacher and (manager or mb.member_ref(auth.uid(),s.student,s.class_name) is not null) then s.class_name end)
  order by a.seed) into players from mb.competitors a join mb.students s using(student) where a.cup=cid;
 select jsonb_agg(to_jsonb(r) order by r.stage,r.pool,r.pos) into stats from mb.cup_table(cid) r;
 select jsonb_agg(to_jsonb(r) order by r.stage,r.player,r.opponent) into schedule from mb.cup_scores(cid) r;
 return jsonb_build_object('id',cid,'revision',revision,'title',c.title,'created',c.created,'seconds',c.seconds,'stage',c.stage,'finished',c.finished,
 'pools',c.pools,'me',me,'players',players,'stats',stats,'turns',schedule);
end $$;

create function public.mb_arena(op text,data jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select mb.arena(op,data,false)
$$;
-- Both roles can call the private dispatcher. Teacher mode always checks auth.uid().
create function public.mb_cup_admin(op text,data jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select mb.arena(op,data,true)
$$;
revoke all on function mb.invalidate_arena(),mb.cup_scores(uuid),mb.cup_table(uuid),mb.cup_advance(uuid,boolean),
 mb.arena(text,jsonb,boolean),public.mb_arena(text,jsonb),public.mb_cup_admin(text,jsonb) from public,anon,authenticated;
grant execute on function mb.arena(text,jsonb,boolean) to anon,authenticated;
grant execute on function public.mb_arena(text,jsonb) to anon;
grant execute on function public.mb_cup_admin(text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- Throttle failed code lookups per network. Store only short-lived hashed buckets.
create table mb.code_attempts (source bytea primary key, since_time timestamptz not null, failures int not null);
alter table mb.code_attempts enable row level security;
revoke all on mb.code_attempts from public,anon,authenticated;

create table mb.study_progress(
 student text primary key references mb.students(student) on delete cascade,
 ticket uuid unique, expires timestamptz,
 best jsonb not null default '{}', recent jsonb not null default '[]'
);
alter table mb.study_progress enable row level security;
revoke all on mb.study_progress from public,anon,authenticated;
create or replace function mb.invalidate_arena() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 delete from mb.arena_sessions where student=new.student;
 update mb.study_progress set ticket=null,expires=null where student=new.student;
 return new;
end $$;

alter table mb.exams add column created_by uuid;
alter table mb.cups add column created_by uuid;
create table mb.assignments (
 id uuid primary key default gen_random_uuid(), teacher uuid not null, class_name text not null,
 lesson int not null check(lesson between 1 and 30), created timestamptz not null default clock_timestamp(),
 closed timestamptz
);
create unique index unique_teacher_lesson on mb.assignments(teacher,class_name,lesson) where closed is null;
create table mb.work (
 assignment uuid references mb.assignments on delete cascade,
 student text references mb.students on delete cascade,
 started timestamptz not null default clock_timestamp(), submitted timestamptz,
 stars int not null default 0, wpm int, accuracy numeric, attempts int not null default 0,
 primary key (assignment,student)
);
alter table mb.assignments enable row level security;
alter table mb.work enable row level security;
revoke all on mb.assignments,mb.work from public,anon,authenticated;

-- Admins and teaching accounts use different portals and server-side privileges.
alter table mb.teachers
 add column delegated_admin boolean not null default false,
 add column enabled boolean not null default true,
 add column join_code text not null unique default upper(left(replace(gen_random_uuid()::text,'-',''),10));
alter table mb.entries add column result_ref text not null default ('HS-'||upper(left(gen_random_uuid()::text,8)));
create table mb.connections (
 teacher uuid not null references mb.teachers on delete cascade,
 student text not null references mb.students on delete cascade,
 grade text not null,
 student_ref text not null default ('HS-'||upper(left(gen_random_uuid()::text,8))),
 joined timestamptz not null default clock_timestamp(),
 primary key (teacher,student), unique(teacher,student_ref)
);
create index connections_by_student on mb.connections(student);
alter table mb.connections enable row level security;
revoke all on mb.connections from public, anon, authenticated;

-- Gmail is a username, not an assertion that the teacher owns a mailbox.
-- Only the signup Edge Function sets the private Auth alias and app_metadata.
create function mb.staff(portal text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); t mb.teachers;
begin
 if portal='teacher' then
  insert into mb.teachers(id)
   select u.id from auth.users u where u.id=caller and u.deleted_at is null
    and u.email ~ '^t-[0-9a-f]{48}@teacher[.][a-z0-9-]+[.]supabase[.]co$'
    and u.raw_app_meta_data->>'mb_gmail' ~ '^[a-z0-9][a-z0-9.]{0,62}[a-z0-9]@gmail[.]com$'
    and u.email_confirmed_at is not null and not u.is_anonymous and not u.is_sso_user
    and (u.banned_until is null or u.banned_until<=now())
   on conflict (id) do nothing;
 end if;
 select * into t from mb.teachers where id=caller and enabled for share;
 if not found or portal is distinct from (case when t.is_owner or t.delegated_admin then 'admin' else 'teacher' end) then
  raise exception 'Tài khoản không có quyền vào khu vực này.';
 end if;
 return jsonb_build_object('portal',portal,'owner',t.is_owner,'join_code',case when portal='teacher' then t.join_code end);
end $$;
create function public.mb_staff(portal text) returns jsonb
language sql security invoker set search_path='' as $$select mb.staff(portal)$$;
revoke all on function mb.staff(text),public.mb_staff(text) from public,anon,authenticated;
grant execute on function mb.staff(text),public.mb_staff(text) to authenticated;

create function mb.signup_available(addr text) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select from auth.users where lower(email)=addr or raw_app_meta_data->>'mb_gmail'=addr)
  and (select count(*) from auth.users where created_at>now()-interval '1 hour' and raw_app_meta_data ? 'mb_gmail')<100
$$;
create function public.mb_signup_available(addr text) returns boolean
language sql stable security invoker set search_path='' as $$select mb.signup_available(addr)$$;
revoke all on function mb.signup_available(text),public.mb_signup_available(text) from public,anon,authenticated;
grant usage on schema mb to service_role;
grant execute on function mb.signup_available(text),public.mb_signup_available(text) to service_role;

-- Resolve student IDs only inside trusted functions. A teacher sees a separate
-- class reference, never the FBN used for student sign-in.
create function mb.member_ref(tid uuid,sid text,grade_name text) returns text
language sql stable security invoker set search_path='' as $$
 select c.student_ref from mb.connections c where c.teacher=tid and c.student=sid and c.grade=grade_name
$$;
revoke all on function mb.member_ref(uuid,text,text) from public,anon,authenticated;

-- An assignment can be delivered to the school roster by an admin, or to
-- explicitly connected students by their own teacher.
create function mb.receives(instructor uuid,pupil text,grade_name text) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from mb.teachers t where t.id=instructor and t.enabled and
  (t.is_owner or t.delegated_admin or mb.member_ref(t.id,pupil,grade_name) is not null))
$$;
revoke all on function mb.receives(uuid,text,text) from public,anon,authenticated;

create function mb.my_lessons(s mb.students) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('lesson',a.lesson,'source',case when t.is_owner or t.delegated_admin then 'Nhà trường' else t.join_code end,'created',a.created,'stars',coalesce(w.stars,0),
  'attempts',coalesce(w.attempts,0),'started',w.started) order by a.created desc),'[]'::jsonb)
 from mb.assignments a join mb.teachers t on a.teacher=t.id left join mb.work w on w.assignment=a.id and w.student=s.student
 where a.closed is null and a.class_name=s.class_name and mb.receives(a.teacher,s.student,s.class_name)
$$;
revoke all on function mb.my_lessons(mb.students) from public,anon,authenticated;

create function mb.classroom(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); manager boolean; grade text:=upper(btrim(data->>'grade'));
 grades jsonb; pupils jsonb; tasks jsonb; lesson_id int;
begin
 select is_owner or delegated_admin into manager from mb.teachers where id=auth.uid() and enabled for share;
 if not found then raise exception 'Cần quyền giáo viên.'; end if;
 select coalesce(jsonb_agg(distinct class_name order by class_name),'[]') into grades
 from mb.students where manager or mb.member_ref(caller,student,class_name) is not null;
 if op='list' and coalesce(grade,'')='' then grade:=grades->>0; end if;
 if grade is null and op='list' then
  return jsonb_build_object('grades',grades,'students','[]'::jsonb,'tasks','[]'::jsonb);
 end if;
 if (grades ? grade) is not true then raise exception 'Lớp không khả dụng.'; end if;
 if op='assign' then
  lesson_id:=(data->>'lesson')::int;
  if (lesson_id between 1 and 30) is not true then raise exception 'Chọn bài từ 1 đến 30.'; end if;
  insert into mb.assignments(teacher,class_name,lesson) values(caller,grade,lesson_id) on conflict do nothing;
  if not found then raise exception 'Lớp đang có bài này. Hãy làm mới danh sách.'; end if;
 elsif op='close' then
  update mb.assignments set closed=clock_timestamp() where id=(data->>'id')::uuid
   and class_name=grade and closed is null and (manager or teacher=caller);
  if not found then raise exception 'Không thể kết thúc học phần này.'; end if;
 elsif op is distinct from 'list' then raise exception 'Yêu cầu không hợp lệ.';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('student',case when manager then s.student else mb.member_ref(caller,s.student,s.class_name) end,'fullname',s.fullname,'active',s.active,
  'best',coalesce(p.best,'{}'),'latest',p.recent->0) order by s.fullname,s.student),'[]') into pupils
 from mb.students s left join mb.study_progress p using(student) where s.class_name=grade and (manager or mb.member_ref(caller,s.student,s.class_name) is not null);
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'lesson',a.lesson,'created',a.created,'closed',a.closed,
  'manage',manager or a.teacher=caller,'mine',a.teacher=caller,'source',case when t.is_owner or t.delegated_admin then 'Nhà trường' else t.join_code end,
  'members',(select coalesce(jsonb_agg(case when manager then p.student else mb.member_ref(caller,p.student,grade) end),'[]') from mb.students p
    where p.class_name=grade and mb.receives(a.teacher,p.student,grade)),
  'work',coalesce((select jsonb_object_agg(case when manager then w.student else mb.member_ref(caller,w.student,grade) end,
  jsonb_build_object('started',w.started,'submitted',w.submitted,'attempts',w.attempts,
    'stars',w.stars,'wpm',w.wpm,'accuracy',w.accuracy)) from mb.work w join mb.students s using(student)
  where w.assignment=a.id and s.class_name=grade and (manager or mb.member_ref(caller,w.student,grade) is not null)),'{}')) order by a.closed is not null,a.created desc),'[]')
 into tasks from mb.assignments a join mb.teachers t on t.id=a.teacher where a.class_name=grade and (manager or a.teacher=caller);
 return jsonb_build_object('grade',grade,'grades',grades,'students',pupils,'tasks',tasks);
end $$;
create function public.mb_classroom(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.classroom(op,data)$$;
revoke all on function mb.classroom(text,jsonb),public.mb_classroom(text,jsonb) from public,anon,authenticated;
grant execute on function mb.classroom(text,jsonb),public.mb_classroom(text,jsonb) to authenticated;

create function mb.study(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sid text; pupil text; grade text; s mb.students; rec mb.study_progress; arena_ticket uuid; instructor uuid;
 b jsonb; r jsonb; merged jsonb; token uuid;
 hdr jsonb; bucket bytea;
begin
 if data is null or octet_length(data::text)>25000 then raise exception 'Dữ liệu không hợp lệ.'; end if;
 if op in ('register','login') then
  sid:=upper(btrim(data->>'student'));
  if (sid ~ '^FBN[0-9]{5}$') is not true then raise exception 'Nhập FBN và đúng 5 chữ số, ví dụ FBN01234.'; end if;
  hdr:=nullif(current_setting('request.headers',true),'')::jsonb;
  bucket:=sha256(convert_to(coalesce(hdr->>'cf-connecting-ip',split_part(hdr->>'x-forwarded-for',',',1),'local'),'UTF8'));
  delete from mb.code_attempts where since_time < now()-interval '1 minute';
  if exists(select from mb.code_attempts where source=bucket and failures>=15) then
   return jsonb_build_object('error','Đã thử sai nhiều lần. Vui lòng chờ một phút rồi thử lại.');
  end if;
  if op='register' then
   pupil:=normalize(btrim(regexp_replace(data->>'fullname','[[:space:]]+',' ','g')),NFC);
   grade:=upper(normalize(btrim(regexp_replace(data->>'class_name','[[:space:]]+',' ','g')),NFC));
   if (length(pupil) between 1 and 100 and length(grade) between 1 and 24) is not true then
    raise exception 'Kiểm tra lại họ tên và lớp.';
   end if;
   insert into mb.students(student,fullname,class_name) values(sid,pupil,grade) on conflict(student) do nothing;
   if not found then
    insert into mb.code_attempts values(bucket,now(),1) on conflict(source) do update set failures=mb.code_attempts.failures+1;
    return jsonb_build_object('error','Mã HS đã được đăng ký. Hãy chọn Đăng nhập hoặc liên hệ giáo viên.');
   end if;
  end if;
  update mb.students set last_login=clock_timestamp(),logins=logins+1 where student=sid and active returning * into s;
  if not found then
   insert into mb.code_attempts values(bucket,now(),1) on conflict(source) do update set failures=mb.code_attempts.failures+1;
   return jsonb_build_object('error','Mã HS chưa đúng hoặc tài khoản đã bị khóa.');
  end if;
  insert into mb.study_progress(student,ticket,expires) values(sid,gen_random_uuid(),now()+interval '8 hours')
   on conflict(student) do update set ticket=excluded.ticket,expires=excluded.expires returning * into rec;
  return jsonb_build_object('fullname',s.fullname,'class_name',s.class_name,'local_id',s.local_id,'study_token',rec.ticket,'best',rec.best,'recent',rec.recent,'tasks',mb.my_lessons(s));
 end if;
 token:=(data->>'token')::uuid;
 select x.* into s from mb.students x join mb.study_progress p using(student)
  where p.ticket=token and p.expires>now() and x.active for share of x;
 if not found then raise exception 'Phiên học đã hết. Hãy đăng nhập lại bằng mã FBN.'; end if;
 select * into rec from mb.study_progress where student=s.student and ticket=token for update;
 if not found then raise exception 'Hãy đăng nhập lại bằng mã FBN.'; end if;
 if op in ('connections','join_teacher','leave_teacher') then
  if op='join_teacher' then
   select id into instructor from mb.teachers where enabled and not is_owner and not delegated_admin
    and join_code=upper(btrim(data->>'code')) for share;
   if not found then raise exception 'Mã giáo viên không đúng hoặc đã ngừng hoạt động.'; end if;
   insert into mb.connections(teacher,student,grade) values(instructor,s.student,s.class_name)
    on conflict(teacher,student) do update set grade=excluded.grade;
  elsif op='leave_teacher' then
   delete from mb.connections c using mb.teachers t
    where c.teacher=t.id and c.student=s.student and t.join_code=upper(btrim(data->>'code'));
  end if;
  return (select coalesce(jsonb_agg(t.join_code order by c.joined),'[]') from mb.connections c
    join mb.teachers t on t.id=c.teacher where c.student=s.student and c.grade=s.class_name);
 end if;
 if op='tasks' then return mb.my_lessons(s); end if;
 if op='begin_lesson' then
  insert into mb.work(assignment,student)
  select id,s.student from mb.assignments where class_name=s.class_name and mb.receives(teacher,s.student,s.class_name) and lesson=(data->>'lesson')::int
   and closed is null on conflict do nothing;
  return '{}'::jsonb;
 end if;
 if op='logout' then
  update mb.study_progress set ticket=null,expires=null where student=s.student;
  return '{}'::jsonb;
 end if;
 if op='verify' then
  if mb.student_match(s,data->>'fullname',data->>'class_name') is not true then
   raise exception 'Thông tin chưa khớp. Hãy kiểm tra họ tên và lớp.';
  end if;
  insert into mb.arena_sessions(student) values(s.student)
   on conflict(student) do update set token=excluded.token,expires=excluded.expires returning arena_sessions.token into arena_ticket;
  return jsonb_build_object('arena_token',arena_ticket);
 end if;
 if op is distinct from 'sync' then raise exception 'Yêu cầu không hợp lệ.'; end if;

 -- Only bounded numeric practice summaries are synchronized. No answer, profile or exam fields.
 b:=data->'best'; r:=data->'recent';
 if jsonb_typeof(b) is distinct from 'object' or jsonb_typeof(r) is distinct from 'array'
  or jsonb_array_length(r)>30 then raise exception 'Tiến độ không hợp lệ.'; end if;
 select coalesce(jsonb_object_agg(k,v),'{}') into merged from (
   select key k,max(value::int) v from (
     select * from jsonb_each_text(rec.best) union all select * from jsonb_each_text(b)
   ) u where key ~ '^([1-9]|[12][0-9]|30)$' and value ~ '^[1-3]$' group by key
 ) t;
 select coalesce(jsonb_agg(z.summary order by z.ts desc),'[]') into r from (
   select distinct on (d.submitted) d.submitted ts,
    jsonb_build_object('id',d.id,'stars',d.stars,'wpm',d.wpm,'accuracy',d.accuracy,
     'elapsed',round(d.elapsed,1),'submitted',d.submitted) summary
   from jsonb_to_recordset(rec.recent || r) as d(id int,stars int,wpm int,accuracy numeric,elapsed numeric,submitted timestamptz)
   where d.id between 0 and 30 and d.stars between 0 and 3 and d.wpm between 0 and 100000
    and d.accuracy between 0 and 100 and d.elapsed between 0 and 86400
    and d.submitted between '2020-01-01'::timestamptz and now()+interval '1 day'
   order by d.submitted desc limit 30
 ) z;
 -- Each submitted time is counted once. A pre-assignment score cannot complete a new assignment.
 insert into mb.work as w (assignment,student,submitted,stars,wpm,accuracy,attempts)
 select a.id,s.student,max(d.submitted),max(d.stars),(array_agg(d.wpm order by d.submitted desc))[1],
   (array_agg(d.accuracy order by d.submitted desc))[1],count(*)::int
 from mb.assignments a join jsonb_to_recordset(r) as d(id int,submitted timestamptz,stars int,wpm int,accuracy numeric)
  on d.id=a.lesson and d.submitted>=a.created
 left join mb.work old on old.assignment=a.id and old.student=s.student
 where a.closed is null and a.class_name=s.class_name and mb.receives(a.teacher,s.student,s.class_name) and (old.submitted is null or d.submitted>old.submitted)
  and not exists(select from jsonb_array_elements(rec.recent) t where (t->>'submitted')::timestamptz=d.submitted)
 group by a.id
 on conflict (assignment,student) do update set submitted=excluded.submitted,stars=greatest(w.stars,excluded.stars),
  wpm=excluded.wpm,accuracy=excluded.accuracy,attempts=w.attempts+excluded.attempts;
 update mb.study_progress set best=merged,recent=r where student=s.student;
 return jsonb_build_object('best',merged,'recent',r);
end $$;
create function public.mb_study(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.study(op,data)$$;
revoke all on function mb.study(text,jsonb),public.mb_study(text,jsonb) from public,anon,authenticated;
grant execute on function mb.study(text,jsonb),public.mb_study(text,jsonb) to anon;
-- Only the administrator issuing the invitation receives its single-use secret.
create table mb.admin_invites (
 email text primary key,
 invited_by uuid not null references mb.teachers(id) on delete cascade,
 token_hash bytea not null unique,
 expires timestamptz not null
);
alter table mb.admin_invites enable row level security;
revoke all on mb.admin_invites from public,anon,authenticated;

-- The activation service checks the invitation before creating an Auth user,
-- then locks and checks it again before atomically granting and consuming it.
create function mb.admin_activation(addr text,invitation text,new_user uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if (invitation ~ '^[0-9a-f]{64}$') is not true then return false; end if;
 perform 1 from mb.admin_invites i join mb.teachers t on t.id=i.invited_by
  where i.email=addr and i.token_hash=sha256(convert_to(invitation,'UTF8'))
    and i.expires>clock_timestamp() and t.enabled and (t.is_owner or t.delegated_admin)
  for update of i for share of t;
 if not found then return false; end if;
 if new_user is null then return true; end if;
 perform 1 from auth.users u where u.id=new_user and lower(u.email)=addr
   and u.email_confirmed_at is not null and u.deleted_at is null
   and (u.banned_until is null or u.banned_until<=now()) and not u.is_anonymous and not u.is_sso_user
   and u.raw_app_meta_data->>'mb_gmail' is null and u.raw_app_meta_data->>'mb_admin_signup'='true'
  for share;
 if not found then return false; end if;
 insert into mb.teachers(id,delegated_admin) values(new_user,true) on conflict(id) do nothing;
 if not found then return false; end if;
 delete from mb.admin_invites where email=addr;
 return true;
end $$;
create function public.mb_admin_activation(addr text,invitation text,new_user uuid) returns boolean
language sql security invoker set search_path='' as $$select mb.admin_activation(addr,invitation,new_user)$$;
revoke all on function mb.admin_activation(text,text,uuid),public.mb_admin_activation(text,text,uuid) from public,anon,authenticated;
grant execute on function mb.admin_activation(text,text,uuid),public.mb_admin_activation(text,text,uuid) to service_role;

-- All active administrators manage accounts. The original account is protected from revocation.
create function mb.teacher_team(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); primary_account boolean; target_id uuid; addr text; members jsonb;
 pending jsonb:='[]'; invitation text;
begin
 select is_owner into primary_account from mb.teachers where id=caller and enabled and (is_owner or delegated_admin) for share;
 if not found then raise exception 'Tài khoản chưa được cấp quyền quản trị.'; end if;
 if op is distinct from 'list' then
  addr:=lower(btrim(data->>'email'));
  if op in ('grant','reissue') then
   if (length(addr) between 5 and 254 and addr ~ '^[a-z0-9_%+-][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*[.][a-z]{2,63}$'
       and addr not like '%@teacher.%.supabase.co' and position('..' in addr)=0
       and position('.@' in addr)=0 and length(split_part(addr,'@',1))<=64) is not true then
    raise exception 'Email quản trị không hợp lệ.';
   end if;
   if op='reissue' then
    perform 1 from mb.admin_invites where email=addr for update;
    if not found then raise exception 'Lời mời không còn hiệu lực. Hãy làm mới danh sách.'; end if;
   end if;
   select u.id into target_id from auth.users u
    where lower(u.email)=addr and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now()) and not u.is_anonymous and not u.is_sso_user
      and u.raw_app_meta_data->>'mb_gmail' is null
    for share;
   if found and op='grant' then
    insert into mb.teachers(id,delegated_admin) values(target_id,true) on conflict(id) do nothing;
    if not found then raise exception 'Tài khoản này đã có quyền.'; end if;
    delete from mb.admin_invites where email=addr;
   elsif exists(select from auth.users where lower(email)=addr) then
    raise exception 'Chưa có tài khoản đủ điều kiện. Hãy kiểm tra trạng thái email và làm mới danh sách.';
   else
    invitation:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    insert into mb.admin_invites(email,invited_by,token_hash,expires)
     values(addr,caller,sha256(convert_to(invitation,'UTF8')),clock_timestamp()+interval '24 hours')
     on conflict(email) do update set invited_by=excluded.invited_by,token_hash=excluded.token_hash,expires=excluded.expires;
   end if;
  elsif op='cancel' then
   delete from mb.admin_invites where email=addr;
   if not found then raise exception 'Lời mời không còn hiệu lực. Hãy làm mới danh sách.'; end if;
  elsif op='revoke' then
   delete from mb.teachers t using auth.users u where u.id=t.id and t.id=(data->>'id')::uuid
    and lower(u.email)=addr and t.id<>caller and not t.is_owner and t.delegated_admin;
   if not found then raise exception 'Không thể thu hồi quyền này.'; end if;
  elsif op='status' and jsonb_typeof(data->'enabled')='boolean' then
   update mb.teachers set enabled=(data->>'enabled')::boolean where id=(data->>'id')::uuid
    and not is_owner and not delegated_admin;
   if not found then raise exception 'Không thể đổi trạng thái.'; end if;
  else raise exception 'Yêu cầu không hợp lệ.'; end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('email',coalesce(u.raw_app_meta_data->>'mb_gmail',u.email),
  'id',t.id,'owner',t.is_owner,'me',t.id=caller,'admin',t.is_owner or t.delegated_admin,'enabled',t.enabled)
  order by t.is_owner desc,t.delegated_admin desc,u.email),'[]') into members
 from mb.teachers t join auth.users u on u.id=t.id;
 select coalesce(jsonb_agg(jsonb_build_object('email',email,'expires',expires) order by expires desc),'[]')
  into pending from mb.admin_invites;
 return jsonb_build_object('owner',primary_account,'members',members,'total',jsonb_array_length(members),
  'pending',pending,'invitation',invitation);
end $$;
create function public.mb_teacher_team(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.teacher_team(op,data)$$;
revoke all on function mb.teacher_team(text,jsonb),public.mb_teacher_team(text,jsonb) from public,anon,authenticated;
grant execute on function mb.teacher_team(text,jsonb),public.mb_teacher_team(text,jsonb) to authenticated;
-- Synchronized speed rounds. A room code is separate from every student's login.
create table mb.live_rooms(
 code text primary key default upper(left(replace(gen_random_uuid()::text,'-',''),7)),
 created_by uuid not null, created timestamptz not null default now(),
 title text not null, prompts text[] not null, seconds int not null,
 round_no int not null default 0, starts timestamptz, finished boolean not null default false
);
create index live_host on mb.live_rooms(created_by,created desc);
create table mb.live_seats(
 room text references mb.live_rooms on delete cascade, participant text, seat int not null,
 guest_name text check(length(guest_name) between 1 and 100),
 -- Existing account seats keep their roster foreign key. Guests exist only in this room.
 student text generated always as (case when guest_name is null then participant end) stored
  references mb.students on delete cascade,
 primary key(room,participant), unique(room,seat)
);
create table mb.live_scores(
 room text, participant text, round_no int, hits int not null, typed int not null, ms int not null,
 points int not null, done boolean not null, primary key(room,participant,round_no),
 foreign key(room,participant) references mb.live_seats on delete cascade
);
alter table mb.live_rooms enable row level security;
alter table mb.live_seats enable row level security;
alter table mb.live_scores enable row level security;
revoke all on mb.live_rooms,mb.live_seats,mb.live_scores from public,anon,authenticated;

create function mb.live(op text,data jsonb,host boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); manager boolean; sid text; r mb.live_rooms; questions text[];
 duration int; n int; elapsed bigint; target text; answer text; hits int; amount int; pts int;
 tick timestamptz; state text; standings jsonb; everyone boolean; myseat int; viewed text;
 guest_name text;
begin
 if data is null or octet_length(data::text)>35000 then raise exception 'Dữ liệu quá dài.'; end if;
 if op is null or host is null then raise exception 'Yêu cầu không hợp lệ.'; end if;
 if host then
  select is_owner or delegated_admin into manager from mb.teachers where id=caller and enabled for share;
  if not found then raise exception 'Tài khoản chưa được cấp quyền tổ chức thi.'; end if;
  if op='list' then
   return (select coalesce(jsonb_agg(to_jsonb(l) order by created desc),'[]') from (
    select code,title,round_no,cardinality(prompts) as rounds,finished,created from mb.live_rooms
     where manager or created_by=caller order by finished,created desc limit 100) l);
  end if;
  if op='create' then
   duration:=(data->>'seconds')::int;
   select array_agg(normalize(btrim(v),NFC) order by ord) into questions
    from jsonb_array_elements_text(data->'prompts') with ordinality as q(v,ord);
   if (length(btrim(data->>'title')) between 1 and 80 and duration between 15 and 300
       and cardinality(questions) between 1 and 10) is not true
       or exists(select from unnest(questions) v where v is null or length(v) not between 1 and 600) then
    raise exception 'Cần tiêu đề, 1–10 câu (tối đa 600 ký tự mỗi câu) và 15–300 giây mỗi câu.';
   end if;
   insert into mb.live_rooms(created_by,title,seconds,prompts)
    values(caller,btrim(data->>'title'),duration,questions) returning * into r;
   return jsonb_build_object('code',r.code);
  end if;
  if op not in ('view','next','finish') then raise exception 'Yêu cầu không hợp lệ.'; end if;
 else
  if op not in ('check','join','view','type','submit') then raise exception 'Yêu cầu không hợp lệ.'; end if;
  if data->>'ticket' is not null then
   -- A per-room secret, never a name or seat number, identifies a returning guest.
   if (data->>'ticket') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'Phiên dự thi không hợp lệ.';
   end if;
   sid:='guest:'||lower(data->>'ticket');
  elsif data->>'token' is not null then
   -- Preserve sessions opened by earlier versions of the student page.
   select s.student into sid from mb.students s join mb.study_progress p using(student)
    where p.ticket=(data->>'token')::uuid and p.expires>now() and s.active for share of s;
   if not found then raise exception 'Hãy đăng nhập học sinh lại.'; end if;
  elsif op<>'check' then
   raise exception 'Thiếu phiên dự thi. Hãy nhập lại mã phòng.';
  end if;
 end if;
 viewed:=upper(btrim(data->>'code'));
 if op in ('join','next','finish') then
  select * into r from mb.live_rooms where code=viewed for update;
 else
  select * into r from mb.live_rooms where code=viewed for share;
 end if;
 if not found or (host and not manager and r.created_by<>caller) then
  if host then raise exception 'Không tìm thấy phòng thi trực tiếp.'; end if;
  raise exception 'Mã phòng thi không hợp lệ. Em hãy nhập lại mã.';
 end if;
 if not host then
  select seat into myseat from mb.live_seats where room=r.code and participant=sid;
  if op in ('check','join') then
   if r.finished then raise exception 'Phòng thi đã kết thúc và không còn hoạt động.'; end if;
   if myseat is null then
    if r.round_no<>0 then raise exception 'Cuộc thi đã bắt đầu. Phòng đã ngừng nhận thí sinh mới.'; end if;
    if exists(select from mb.live_seats where room=r.code and seat=200) then
     raise exception 'Phòng đã đủ 200 thí sinh.';
    end if;
   end if;
   if op='check' then
    return jsonb_build_object('title',r.title,'resume',myseat is not null);
   end if;
  end if;
  if myseat is null then
   if op<>'join' then raise exception 'Phiên dự thi không hợp lệ. Hãy nhập lại mã phòng.'; end if;
   if data->>'ticket' is not null then
    guest_name:=normalize(btrim(regexp_replace(data->>'fullname','[[:space:]]+',' ','g')),NFC);
    if (jsonb_typeof(data->'fullname')='string' and length(guest_name) between 1 and 100) is not true then
     raise exception 'Em hãy nhập họ và tên (tối đa 100 ký tự).';
    end if;
   end if;
   select coalesce(max(seat),0)+1 into myseat from mb.live_seats where room=r.code;
   insert into mb.live_seats(room,participant,seat,guest_name) values(r.code,sid,myseat,guest_name);
  end if;
 end if;
 tick:=clock_timestamp();
 elapsed:=floor(extract(epoch from tick-r.starts)*1000)::bigint;
 target:=r.prompts[r.round_no];
 if op in ('type','submit') and not r.finished and r.round_no=(data->>'round')::int
     and elapsed between 0 and 1000*r.seconds then
  answer:=normalize(coalesce(data->>'answer',''),NFC);
  amount:=length(answer);
  if amount>1200 then raise exception 'Bài gõ quá dài.'; end if;
  select count(*) into hits from generate_series(1,least(amount,length(target))) i
   where substr(target,i,1)=substr(answer,i,1);
  pts:=coalesce(floor(1000.0*hits*hits/length(target)/nullif(amount,0)),0)::int;
  if answer=target then pts:=pts+floor(200.0*(1-elapsed/(1000.0*r.seconds)))::int; end if;
  insert into mb.live_scores as old values(r.code,sid,r.round_no,hits,amount,elapsed,pts,op='submit' or answer=target)
   on conflict(room,participant,round_no) do update set hits=excluded.hits,typed=excluded.typed,ms=excluded.ms,
    points=excluded.points,done=excluded.done where not old.done and old.ms<=excluded.ms;
 end if;
 select count(*),coalesce(bool_and(coalesce(b.done,false)),false) into n,everyone from mb.live_seats a
  left join mb.live_scores b on b.room=a.room and b.participant=a.participant and b.round_no=r.round_no where a.room=r.code;
 state:=case when r.finished then 'finished' when r.round_no=0 then 'lobby'
   when elapsed<0 then 'countdown' when elapsed>=r.seconds*1000 or everyone then 'review' else 'typing' end;
 if op in ('next','finish') then
  if (data->>'round')::int is distinct from r.round_no or state not in ('lobby','review') then
   raise exception 'Hãy chờ câu hiện tại kết thúc và kiểm tra lại bảng điểm.';
  end if;
  if op='next' then
   if n=0 or r.round_no>=cardinality(r.prompts) then raise exception 'Cần có thí sinh và câu tiếp theo.'; end if;
   update mb.live_rooms set round_no=round_no+1,starts=clock_timestamp()+interval '5 seconds' where code=r.code;
  else
   update mb.live_rooms set finished=true where code=r.code;
  end if;
  return '{}'::jsonb;
 end if;
 with scores as (
  select a.seat, case when host then split_part(btrim(coalesce(a.guest_name,s.fullname)),' ',-1) end as nickname,
   coalesce(sum(b.points),0) as total, coalesce(sum(b.hits),0) as correct,
   max(b.points) filter(where b.round_no=r.round_no) as points,
   max(b.ms) filter(where b.round_no=r.round_no) as ms,
   max(round(100.0*b.hits/greatest(b.typed,1),1)) filter(where b.round_no=r.round_no) as accuracy,
   coalesce(bool_or(b.done) filter(where b.round_no=r.round_no),false) as done
  from mb.live_seats a left join mb.students s using(student) left join mb.live_scores b using(room,participant)
  where a.room=r.code group by a.seat,a.guest_name,s.fullname
 ), ranked as (select *,rank() over(order by total desc,correct desc) as place from scores)
 select coalesce(jsonb_agg(to_jsonb(z) order by place,seat),'[]') into standings from ranked z where host or seat=myseat;
 return jsonb_build_object('title',r.title,'code',r.code,'state',state,'round',r.round_no,'rounds',cardinality(r.prompts),
 'seconds',r.seconds,'elapsed',elapsed,'prompt',case when state in ('typing','review') then target end,
 'count',n,'seat',myseat,'rows',standings);
end $$;
create function public.mb_live_host(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.live(op,data,true)$$;
create function public.mb_live_student(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.live(op,data,false)$$;
revoke all on function mb.live(text,jsonb,boolean),public.mb_live_host(text,jsonb),public.mb_live_student(text,jsonb) from public,anon,authenticated;
grant execute on function mb.live(text,jsonb,boolean) to anon,authenticated;
grant execute on function public.mb_live_host(text,jsonb) to authenticated;
grant execute on function public.mb_live_student(text,jsonb) to anon;
notify pgrst,'reload schema';
commit;
