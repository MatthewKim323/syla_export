-- The course a student is currently working in.
--
-- Set from the Syla panel inside ChatGPT, read by every MCP tool as the
-- default scope when the assistant does not name a course itself.
--
-- Lives on users rather than on a device or a connection because it is a fact
-- about what the student is doing, not about which browser or assistant they
-- happen to be using. Switching course in the panel should scope the answer in
-- Claude too.
alter table users
  add column active_course_id uuid references courses(id) on delete set null,
  add column active_course_set_at timestamptz;

comment on column users.active_course_id is
  'Default retrieval scope. Null means all courses, which is the correct default for cross-course questions.';
