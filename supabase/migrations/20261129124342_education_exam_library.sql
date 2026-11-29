create table finance.exam_papers (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    identity text not null,
    curriculum text not null,
    qualification text not null,
    subject_code text not null,
    subject text not null,
    year smallint,
    session text,
    paper text,
    variant text not null default '',
    duration_minutes smallint check (duration_minutes between 1 and 600),
    maximum_marks smallint check (maximum_marks between 1 and 1000),
    archived boolean not null default false,
    unique (user_id, identity),
    unique (user_id, id)
);

create table finance.exam_documents (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    paper_id uuid not null,
    kind text not null check (kind in ('QP','MS','INSERT','INFO')),
    slot text not null default '',
    sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
    filename text not null,
    source_path text not null,
    source_collection text,
    object_key text not null,
    content_type text not null check (content_type in ('application/pdf','text/plain')),
    size_bytes integer not null check (size_bytes between 1 and 26214400),
    created_at timestamptz not null default now(),
    archived boolean not null default false,
    foreign key (user_id, paper_id) references finance.exam_papers(user_id, id) on delete cascade,
    unique (user_id, id),
    unique (user_id, paper_id, kind, slot, sha256)
);
create index exam_document_lookup on finance.exam_documents (user_id, paper_id, kind, slot, archived, created_at desc);

create table finance.exam_attempts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    paper_id uuid not null,
    question_id uuid not null,
    mark_scheme_id uuid,
    insert_ids uuid[] not null default '{}',
    number integer not null check (number > 0),
    status text not null default 'in_progress' check (status in ('in_progress','submitted','marked')),
    mode text not null check (mode in ('practice','exam')),
    method text not null check (method in ('digital','paper','notebook')),
    started_at timestamptz not null default now(),
    submitted_at timestamptz,
    revised_at timestamptz not null default now(),
    running_since timestamptz,
    timer_enabled boolean not null default false,
    duration_seconds integer check (duration_seconds between 60 and 36000),
    elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
    revision integer not null default 0 check (revision >= 0),
    ink jsonb not null default '{}' check (jsonb_typeof(ink) = 'object' and octet_length(ink::text) <= 3500000),
    score smallint,
    maximum_marks smallint check (maximum_marks between 1 and 1000),
    notes text not null default '' check (char_length(notes) <= 3000),
    work_key text,
    work_name text,
    work_type text check (work_type in ('application/pdf','image/jpeg','image/png')),
    check (score is null or (maximum_marks is not null and score between 0 and maximum_marks)),
    check (mode <> 'exam' or duration_seconds is not null),
    foreign key (user_id,paper_id) references finance.exam_papers(user_id,id),
    foreign key (user_id,question_id) references finance.exam_documents(user_id,id),
    foreign key (user_id,mark_scheme_id) references finance.exam_documents(user_id,id),
    unique (user_id, paper_id, number)
);
create index exam_attempt_recent on finance.exam_attempts (user_id, revised_at desc);

alter table finance.exam_papers enable row level security;
alter table finance.exam_documents enable row level security;
alter table finance.exam_attempts enable row level security;
revoke all on finance.exam_papers, finance.exam_documents, finance.exam_attempts from public, anon, authenticated;
grant select, insert, update on finance.exam_papers, finance.exam_documents, finance.exam_attempts to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
('atlas-exams','atlas-exams',false,26214400,array['application/pdf','text/plain','image/jpeg','image/png']),
('atlas-exam-staging','atlas-exam-staging',false,26214400,array['application/pdf','text/plain','image/jpeg','image/png']);

create policy exam_buckets_server_only on storage.objects as restrictive
for all to anon, authenticated
using (bucket_id not in ('atlas-exams','atlas-exam-staging'))
with check (bucket_id not in ('atlas-exams','atlas-exam-staging'));
