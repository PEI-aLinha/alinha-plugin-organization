-- organization#5: one row per organization once ConsultantAssigned has been published for it, in the same
-- transaction as the publication. The core's answer (newlyAssigned) cannot tell "assigned by an earlier run that
-- failed before publishing" from "already announced", so this row decides instead: a resubmitted registration
-- still announces the consultant, and only once. A delivery record, like public.event_publication, not business
-- data: the assignment itself is audited by the core (tenant.consultant_assigned).
create table organization.consultant_notice (
    tenant_id     uuid primary key,
    consultant    text        not null check (char_length(consultant) <= 255),
    published_at  timestamptz not null
);
