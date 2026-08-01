# MATHEMATICAL CONTENT

Measured on real PSTAT 100 slides. This is what a regression formula looks like
after ordinary PDF text extraction:

```
Y =i β +0 β x +1 j β x +2 k β x x +jk j k ε .i
```

The intended content:

```
Y_i = β_0 + β_1 x_j + β_2 x_k + β_jk x_j x_k + ε_i
```

Nothing is missing. Every glyph survived. The **order** did not, because a PDF
stores positioned glyphs rather than reading order, and subscripts sit on a
different baseline than the symbols they belong to.

This matters more than it first appears. Quantitative courses are exactly where
students are most stuck, so a Classroom Brain that handles prose well and math
badly fails hardest at the moment it is most needed.

---

## 1. THE KEY INSIGHT: TWO REPRESENTATIONS, NOT ONE

The instinct is to recover the LaTeX. That is half right.

Retrieval and answering want different things from the same equation:

| | wants | why |
|---|---|---|
| **Retrieval** (embedding) | prose description | Nobody searches for `β_jk x_j x_k`. They search for "interaction term" or "why does the slope depend on the other variable". An embedding of raw LaTeX matches almost no real student question. |
| **Answering** (the LLM) | the actual notation | Once the right chunk is found, the model needs the real formula to reason with, render, or check a student's work against. |

So we store both, on the same chunk:

```
chunk.text        (embedded)  "...Interaction term. An interaction between Xj
                              and Xk lets the slope of Y with respect to Xj
                              depend on the value of Xk..."

chunk.notation    (not embedded)  "Y_i = \beta_0 + \beta_1 x_j + \beta_2 x_k
                                  + \beta_{jk} x_j x_k + \varepsilon_i"
```

Embedding the description is what makes the chunk findable. Carrying the
notation is what makes the answer correct. Doing only one of the two produces a
Brain that either cannot find the formula or cannot state it.

---

## 2. DETECTION: ONLY PAY WHERE IT IS NEEDED

A vision pass over every page of every deck would cost more than the entire rest
of the pipeline combined. On the real corpus, 749 pages across two courses:
processing all of them costs roughly a hundred times what embedding them does.

So detection comes first, and it is cheap and local. A page is equation-dense
when its extracted text shows several of:

- High ratio of Greek letters and math operators to alphabetic characters
- Isolated single-letter tokens (`x`, `i`, `j`, `k`) surrounded by whitespace
- Interleaved digits and letters with no word boundaries (`+0`, `+1 j`)
- Sub/superscript indicators, summation and integral symbols
- Very low ratio of dictionary words to total tokens

None of these individually is conclusive. Together they separate a slide of
prose from a slide of derivation reliably enough, and both failure directions
are cheap: a missed page keeps today's mediocre text, and a false positive costs
a fraction of a cent.

Realistic hit rate on a quantitative course is 30 to 40% of pages.

---

## 3. THE RECOVERY PASS

For flagged pages only:

1. Render the page region to an image.
2. Send it to a vision model with the surrounding extracted prose as context.
3. Ask for three things back:
   - `latex`: the equations, in order
   - `description`: what the equation says, in the professor's own vocabulary
     where the surrounding text supplies it
   - `prose`: the page's non-equation text, cleanly ordered
4. Store `description` and `prose` as chunk text; store `latex` alongside.

Passing the surrounding prose as context matters. "This is the interaction term
we discussed in Lecture 11" is information the image alone does not carry, and
it is what makes the description searchable in the student's own course
vocabulary rather than in generic textbook phrasing.

---

## 4. COST

Per equation-dense page, roughly a third of a cent with a small vision model.

| scope | pages | cost |
|---|---|---|
| One quantitative course, ~35% of 400 pages | 140 | ~$0.45 |
| A full quantitative semester, 4 courses | ~550 | ~$1.80 |

Set against roughly $0.02 to embed the same semester, this is the dominant
processing cost in the product, and still small in absolute terms.

Implication for pricing: this belongs on Pro, or is metered on free. It is the
first feature whose cost is worth a line item.

---

## 5. WHY THIS IS NOT BUILT YET

It should not be built before retrieval works, for one reason: **we cannot
measure whether it helps.**

The eval harness (task 20) is what turns "the math looks better" into "nDCG@10
on formula questions went from 0.31 to 0.67". Without it we would be spending
the most expensive processing budget in the product on a change we cannot
evaluate, tuning detection thresholds by vibe.

The right order:

1. Build retrieval and the eval harness.
2. Write 15 real formula questions against PSTAT 100 and ECON 10A.
3. Measure how badly they fail today. This is the number that justifies the work.
4. Build the recovery pass.
5. Measure again.

Step 3 may also reveal the problem is smaller than it looks. Students ask "what
is an interaction term" far more often than they ask "reproduce equation 4.2",
and the first already works because the surrounding prose extracts cleanly. Or
it may reveal the opposite. Either way the answer is a measurement, not a guess.

---

## 6. WHAT NOT TO DO

**Do not exclude equations from chunks.** Tempting, cheap, and wrong: it makes
the Brain silently blind to the part of the slide that carries the most meaning,
with no signal to the student that anything is missing.

**Do not embed raw LaTeX.** It matches almost no real query and pollutes the
vector space with symbol soup.

**Do not run vision over every page.** The cost is a hundred times the rest of
the pipeline and most pages have nothing to recover.

**Do not let a recovered formula lose its citation.** A hallucinated equation
attributed to slide 26 is worse than no equation, because the student will trust
it. Recovered notation carries the same page-level citation as everything else,
and the raw extracted text is retained so a disagreement is inspectable.
