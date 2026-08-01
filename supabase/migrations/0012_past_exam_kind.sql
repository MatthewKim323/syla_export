-- Past exams are their own kind of thing.
--
-- Measured on a real ECON 10A corpus: 221 of 343 artifacts classified as
-- `assignment` were old exams going back to 2015, and they inherited the
-- authority meant for current assignment instructions. A question like "what is
-- price elasticity of demand" returned three exam solutions before the lecture
-- that actually explains it.
--
-- The two are not the same source. Current instructions tell a student what to
-- do; a 2016 midterm is practice material. Their value also inverts by
-- question: worthless for "explain X", excellent for "what will the exam ask".
-- One kind cannot express that, so it becomes two.

alter type artifact_kind add value if not exists 'past_exam';
