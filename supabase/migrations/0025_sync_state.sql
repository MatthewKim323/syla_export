-- Why a browser is not syncing.
--
-- Background sync is the whole basis of a proactive product, and it can decline
-- to run for five ordinary reasons: auto-sync is off, the student is signed
-- out, no classes are selected, the Canvas host permission was revoked, or it
-- is simply not due yet. The scheduler already computes exactly which one and
-- returns it as a reason string, specifically so that a job which quietly does
-- nothing is distinguishable from one that is broken. The caller then dropped
-- it on the floor.
--
-- The result: five syncs in three days, all of them manual, and no way to tell
-- whether the background schedule was disabled, blocked, or working fine and
-- merely not due. On the operator side this is the difference that matters
-- most, because a student with auto-sync off is a student for whom the
-- proactive product does not exist at all, and today they are indistinguishable
-- from a student it is working for.
alter table devices add column if not exists sync_state jsonb;

comment on column devices.sync_state is
  'Last background-sync decision from this browser: {reason, at, nextSyncAt, autoSync}. Why the schedule did or did not run.';
