-- Who can see everyone's failures.
--
-- The health page answers "is Syla working for me" and reads through the
-- user-scoped client, so RLS keeps one student out of another's. That is
-- correct and stays. It also means that when a student's sync breaks at 3am,
-- the only person who can see it is the one person who has already stopped
-- trusting the product.
--
-- An operator view needs the opposite: read across accounts, deliberately. So
-- it needs a flag that is checked in code on the admin client rather than a
-- policy relaxation, because widening RLS to make a dashboard convenient is how
-- a dashboard becomes a data leak.
--
-- A column rather than an env var of email addresses: this is a fact about an
-- account, it should survive a deploy, and it should be visible in the same
-- place as the account's other state.
alter table users add column if not exists is_operator boolean not null default false;

-- The founders, who are already the only two accounts.
update users set is_operator = true
where email in (select email from allowed_emails where note = 'founder');

comment on column users.is_operator is
  'Can read operational state across all accounts. Enforced in code on the admin client, never by relaxing RLS.';
