alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists onboarding_answers jsonb not null default '{}'::jsonb,
  add column if not exists situation text,
  add column if not exists motivations text[] not null default '{}',
  add column if not exists goals text[] not null default '{}';

comment on column public.profiles.onboarding_answers is 'Personalización del onboarding. Puede contener preferencias no financieras.';
comment on column public.profiles.motivations is 'Opciones seleccionadas por el usuario durante el onboarding.';
comment on column public.profiles.goals is 'Objetivos personales seleccionados por el usuario durante el onboarding.';
