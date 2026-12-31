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
declare e mb.exams; out_data jsonb; k text := data->>'code';
begin
 if not exists(select 1 from mb.teachers t where t.id=auth.uid()) then
  raise exception 'Tài khoản chưa được cấp quyền quản trị.';
 end if;
 if op='list' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created desc),'[]'::jsonb) into out_data
  from (select a.*,(select count(*) from mb.entries b where b.code=a.code) as total,
   (select count(b.result) from mb.entries b where b.code=a.code) as done from mb.exams a) x;
  return out_data;
 end if;
 if op='save' and k is null then
  insert into mb.exams(title,class_name,seconds,passage)
   values(btrim(data->>'title'),upper(btrim(data->>'class_name')),(data->>'seconds')::int,normalize(btrim(data->>'passage'),NFC))
   returning * into e;
  return to_jsonb(e);
 end if;
 select * into e from mb.exams a where a.code=k for update;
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
  select coalesce(jsonb_agg((to_jsonb(b)-'ticket') order by b.started desc),'[]'::jsonb)
   into out_data from mb.entries b where b.code=k;
  return out_data;
 when 'reset' then
  update mb.entries set retry=true where code=k and student=data->>'student' and started=(data->>'started')::timestamptz;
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

-- Danh sách học sinh do giáo viên quản lý. Không lấy dữ liệu tự khai từ các bài thi.
create table mb.students (
 student text primary key check(student ~ '^[A-Z0-9_.-]{1,32}$'),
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

create function mb.roster(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare row_data jsonb; sid text; pupil text; grade text; roster jsonb;
begin
 if not exists(select 1 from mb.teachers where id=auth.uid()) then
  raise exception 'Tài khoản chưa được cấp quyền quản trị.';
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
   if (sid ~ '^[A-Z0-9_.-]{1,32}$' and length(pupil) between 1 and 100 and length(grade) between 1 and 24) is not true then
    raise exception 'Kiểm tra mã học sinh, họ tên và lớp.';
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
 from (select student,fullname,class_name,active,last_login,logins from mb.students) r;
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
 sid text; me int; rival int; phase int; c mb.cups; t mb.turns; cid uuid; ticket uuid;
 n int; groups_n int; samples text[]; passage text; answer text; correct int;
 elapsed int; remaining numeric; revision int; result jsonb; stats jsonb; schedule jsonb; players jsonb;
begin
 if teacher is true then
  if not exists(select 1 from mb.teachers where id=auth.uid()) then raise exception 'Cần quyền giáo viên.'; end if;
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
   from mb.cups x where teacher or exists(select from mb.competitors where cup=x.id and student=sid)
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
  insert into mb.cups(title,seconds,pools,passages)
   values(btrim(data->>'title'),(data->>'seconds')::int,groups_n,samples) returning * into c;
  insert into mb.competitors(cup,seed,student,pool)
   select c.id,k,student,1+(k-1)%groups_n from (
    select row_number() over(order by random())::int k,student from mb.students
    where active and student in (select jsonb_array_elements_text(data->'students'))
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
 if op in ('start','submit','close') then
  select * into c from mb.cups where id=cid for update;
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
  case when teacher or a.seed=me then s.fullname else regexp_replace(s.fullname,'^.* ','')||' #'||a.seed end,
  'student',case when teacher then s.student end,'class_name',case when teacher then s.class_name end)
  order by a.seed) into players from mb.competitors a join mb.students s using(student) where a.cup=cid;
 select jsonb_agg(to_jsonb(r) order by r.stage,r.pool,r.pos) into stats from mb.cup_table(cid) r;
 select jsonb_agg(to_jsonb(r) order by r.stage,r.player,r.opponent) into schedule from mb.cup_scores(cid) r;
 return jsonb_build_object('id',cid,'revision',revision,'title',c.title,'seconds',c.seconds,'stage',c.stage,'finished',c.finished,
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

-- Match the full name and student ID for practice. Class confirmation is separate for competitions.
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

create function mb.study(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sid text; pupil text; grade text; s mb.students; rec mb.study_progress; arena_ticket uuid;
 b jsonb; r jsonb; merged jsonb; token uuid;
begin
 if data is null or octet_length(data::text)>25000 then raise exception 'Dữ liệu không hợp lệ.'; end if;
 if op in ('register','login') then
  sid:=upper(btrim(data->>'student'));
  if sid is null or sid !~ '^[A-Z0-9_.-]{1,32}$' then raise exception 'Mã học sinh không hợp lệ.'; end if;
  pupil:=normalize(btrim(regexp_replace(data->>'fullname','[[:space:]]+',' ','g')),NFC);
  if (length(pupil) between 1 and 100) is not true then raise exception 'Hãy nhập họ và tên đã đăng ký.'; end if;
  if op='register' then
   grade:=upper(normalize(btrim(regexp_replace(data->>'class_name','[[:space:]]+',' ','g')),NFC));
   if (length(pupil) between 1 and 100 and length(grade) between 1 and 24) is not true then
    raise exception 'Kiểm tra lại họ tên và lớp.';
   end if;
   insert into mb.students(student,fullname,class_name) values(sid,pupil,grade) on conflict(student) do nothing;
   if not found then raise exception 'Mã HS đã được đăng ký. Hãy chọn Đăng nhập hoặc liên hệ giáo viên.'; end if;
  end if;
  update mb.students set last_login=clock_timestamp(),logins=logins+1 where student=sid and active and lower(fullname)=lower(pupil) returning * into s;
  if not found then raise exception 'Họ tên hoặc mã HS chưa khớp, hoặc tài khoản đã bị khóa.'; end if;
  insert into mb.study_progress(student,ticket,expires) values(sid,gen_random_uuid(),now()+interval '8 hours')
   on conflict(student) do update set ticket=excluded.ticket,expires=excluded.expires returning * into rec;
  return jsonb_build_object('local_id',s.local_id,'study_token',rec.ticket,'best',rec.best,'recent',rec.recent);
 end if;
 token:=(data->>'token')::uuid;
 select x.* into s from mb.students x join mb.study_progress p using(student)
  where p.ticket=token and p.expires>now() and x.active for share of x;
 if not found then raise exception 'Phiên học đã hết. Hãy đăng nhập lại bằng họ tên và mã HS.'; end if;
 select * into rec from mb.study_progress where student=s.student and ticket=token for update;
 if not found then raise exception 'Hãy đăng nhập lại bằng họ tên và mã HS.'; end if;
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
 update mb.study_progress set best=merged,recent=r where student=s.student;
 return jsonb_build_object('best',merged,'recent',r);
end $$;
create function public.mb_study(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.study(op,data)$$;
revoke all on function mb.study(text,jsonb),public.mb_study(text,jsonb) from public,anon,authenticated;
grant execute on function mb.study(text,jsonb),public.mb_study(text,jsonb) to anon;
-- Membership is scoped to the current project. Only the primary account may delegate access.
create function mb.teacher_team(op text,data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); manager boolean; target_id uuid; addr text; members jsonb;
begin
 select is_owner into manager from mb.teachers where id=caller for share;
 if not found then raise exception 'Tài khoản chưa được cấp quyền quản trị.'; end if;
 if op is distinct from 'list' then
  if not manager then raise exception 'Chỉ quản trị chính mới được thay đổi quyền.'; end if;
  addr:=lower(btrim(data->>'email'));
  if (length(addr) between 3 and 254) is not true then raise exception 'Hãy kiểm tra địa chỉ email.'; end if;
  if op='grant' then
   select u.id into target_id from auth.users u
    where lower(u.email)=addr and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now()) and not u.is_anonymous and not u.is_sso_user
    for share;
   if not found then raise exception 'Chưa có tài khoản đang hoạt động với email đã xác nhận. Hãy kiểm tra người dùng trong Supabase.'; end if;
   insert into mb.teachers(id,is_owner) values(target_id,false) on conflict(id) do nothing;
   if not found then raise exception 'Tài khoản này đã có quyền quản trị.'; end if;
  elsif op='revoke' then
   delete from mb.teachers t using auth.users u
    where u.id=t.id and t.id=(data->>'id')::uuid and lower(u.email)=addr and t.id<>caller and not t.is_owner;
   if not found then raise exception 'Không thể thu hồi quyền này. Hãy làm mới danh sách.'; end if;
  else raise exception 'Yêu cầu không hợp lệ.';
  end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('email',u.email,'id',t.id,'owner',t.is_owner,'me',t.id=caller)
       order by t.is_owner desc,u.email),'[]'::jsonb) into members
 from mb.teachers t join auth.users u on u.id=t.id where manager or t.id=caller;
 return jsonb_build_object('owner',manager,'members',members,'total',(select count(*) from mb.teachers));
end $$;
create function public.mb_teacher_team(op text,data jsonb) returns jsonb
language sql security invoker set search_path='' as $$select mb.teacher_team(op,data)$$;
revoke all on function mb.teacher_team(text,jsonb),public.mb_teacher_team(text,jsonb) from public,anon,authenticated;
grant execute on function mb.teacher_team(text,jsonb),public.mb_teacher_team(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
