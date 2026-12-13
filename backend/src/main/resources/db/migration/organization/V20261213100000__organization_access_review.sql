-- The periodic review of who has access to the organization: the Designated Officer confirms the team page lists
-- the right people. One row per confirmation, so the next one is due three months after the latest. Who confirmed
-- is a token `sub` (no name or e-mail, RNF15); `members` is how many people had access at that moment.
create table organization.access_review (
    id           uuid primary key,
    tenant_id    uuid        not null,
    reviewed_by  text        not null check (char_length(reviewed_by) between 1 and 255),
    reviewed_at  timestamptz not null,
    members      integer     not null check (members >= 0)
);

-- "The latest review of this organization".
create index access_review_latest_idx on organization.access_review (tenant_id, reviewed_at desc);
