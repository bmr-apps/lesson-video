-- 별무리 비디오 — 내 수업 영상 프로젝트(장면 JSON) 저장 표. 본인 것만 보이고 고칠 수 있다.
create table if not exists lesson_video.projects (
  id bigint generated always as identity primary key,
  owner uuid not null default bmr.uid(),
  title text not null default '수업 영상',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_title_len check (char_length(title) between 1 and 120)
);

alter table lesson_video.projects enable row level security;

drop policy if exists "내 영상만 읽기" on lesson_video.projects;
create policy "내 영상만 읽기" on lesson_video.projects
  for select to authenticated using (owner = (select bmr.uid()));

drop policy if exists "내 영상 저장" on lesson_video.projects;
create policy "내 영상 저장" on lesson_video.projects
  for insert to authenticated with check (owner = (select bmr.uid()));

drop policy if exists "내 영상 고치기" on lesson_video.projects;
create policy "내 영상 고치기" on lesson_video.projects
  for update to authenticated using (owner = (select bmr.uid())) with check (owner = (select bmr.uid()));

drop policy if exists "내 영상 지우기" on lesson_video.projects;
create policy "내 영상 지우기" on lesson_video.projects
  for delete to authenticated using (owner = (select bmr.uid()));

grant select, insert, update, delete on lesson_video.projects to authenticated;

create index if not exists projects_owner_updated_idx on lesson_video.projects (owner, updated_at desc);

create or replace function lesson_video.projects_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists projects_touch on lesson_video.projects;
create trigger projects_touch before update on lesson_video.projects
  for each row execute function lesson_video.projects_touch();
