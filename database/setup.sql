-- Chạy một lần trong SQL Editor của một dự án Supabase mới.
begin;
create schema if not exists mb;
revoke all on schema mb from public, anon, authenticated;
create table mb.teachers (id uuid primary key references auth.users on delete cascade);
create table mb.exams (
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
 case op
 when 'save' then
  if exists(select 1 from mb.entries b where b.code=k) then
   raise exception 'Đã có học sinh vào thi. Hãy tạo bản sao để sửa đề.';
  end if;
  update mb.exams set title=btrim(data->>'title'),class_name=upper(btrim(data->>'class_name')),
   seconds=(data->>'seconds')::int,passage=normalize(btrim(data->>'passage'),NFC)
   where code=k returning * into e;
 when 'toggle' then
  update mb.exams set archived=false, active=(data->>'active')::boolean where code=k returning * into e;
 when 'results' then
  select coalesce(jsonb_agg((to_jsonb(b)-'ticket') order by b.started desc),'[]'::jsonb)
   into out_data from mb.entries b where b.code=k;
  return out_data;
 when 'reset' then
  update mb.entries set retry=true where code=k and student=data->>'student' and started=(data->>'started')::timestamptz;
  if not found then raise exception 'Hãy làm mới để kiểm tra lượt thi hiện tại.'; end if;
 when 'archive' then
  if e.active then raise exception 'Hãy đóng phòng trước khi lưu trữ.'; end if;
  update mb.exams set archived=coalesce((data->>'archived')::boolean,true) where code=k returning * into e;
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
 if found and mb.student_match(s,new.fullname,new.class_name) is not true then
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
commit;
