-- assessment#4: a task link may name a catalogue id with dots (assessment/<id>/questions/GV.OC-01-Q1). Still no
-- segment starting with a dot, so no `.` or `..`. Same pattern as TaskService.LINK.
ALTER TABLE organization.task DROP CONSTRAINT task_link_check;
ALTER TABLE organization.task ADD CONSTRAINT task_link_check
    CHECK (char_length(link) <= 300 AND link ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$');
