-- When the Designated Officer last asked the assignee about a task (organization#39): at most one reminder a day,
-- so the assignee is not flooded with e-mails.
alter table organization.task add column reminded_at timestamptz;
