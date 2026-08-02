# PREFLIGHT

Two halves. The automated half runs everything reachable without a browser; the
manual half is the part that needs a real Chrome, a real Canvas session, and a
real ChatGPT or Claude account, which no script can stand in for.

Run both before inviting anyone.

## Automated

```bash
cd apps/web
pnpm preflight                          # against localhost
pnpm preflight --base=https://... --i-know   # against a deployment
```

39 checks in about 12 seconds, covering the chain in the order a student meets
it: account, device token, ingest, chunking, embedding, plan limits, OAuth
discovery and exchange, MCP over bearer, the four questions a student actually
asks, isolation, revocation, and deletion.

**It is hermetic.** It creates its own user, course, device, and OAuth client
and deletes all of them in a `finally`, so it never reads or writes a real
student's data. That is not fastidiousness: earlier in this project a test wrote
a probe body over a real lecture PDF and marked it failed. A preflight that can
do that is a liability, not a safety net.

It refuses a non-localhost target without `--i-know`, because it creates and
deletes rows and a mistyped base URL should not be able to do that to production
by accident.

What a passing run proves, and what it does not: it proves every server-side
seam holds and that the pieces connect. It does not prove the extension works,
because the extension needs a browser.

## Manual

The parts a script cannot reach. Do them in order; each depends on the last.

### 1. Install the extension

- [ ] `cd apps/extension && ./build.sh`, then load `dist/syla-for-canvas-*.zip`
      unpacked at `chrome://extensions` with Developer mode on
- [ ] The Syla icon appears and is pinned
- [ ] Open the popup: it shows the signed-out state, not an error

### 2. Sign in

- [ ] Click **Sign in to Syla**. A Syla tab opens.
- [ ] Approve. **Close the tab without touching the popup.**
- [ ] Reopen the popup: it should already be signed in.

That last step is the one worth doing deliberately. Chrome destroys the popup
the moment it loses focus, so the sign-in is completed by an alarm in the
service worker. If the popup still says signed out, that alarm is not firing and
every student will hit it.

### 3. Pick classes and sync

- [ ] Open a Canvas tab and confirm you are signed in to Canvas
- [ ] Popup → **Choose which classes to sync**
- [ ] Only current-term courses are pre-checked, not four years of history
- [ ] Select two courses and sync
- [ ] Progress appears per course, then indexing
- [ ] The dashboard shows both courses with real material and chunk counts

### 4. Background sync

- [ ] Popup → tick **Keep my classes up to date automatically**
- [ ] Chrome asks for permission for your Canvas domain only, not all sites
- [ ] Accept, then untick it: the permission should be handed back
      (`chrome://extensions` → Syla → Site access)

### 5. Connect an assistant

- [ ] Syla → Connections → copy the connection URL
- [ ] In ChatGPT or Claude, add it as a custom connector
- [ ] You are sent to Syla's consent screen, which names the app and lists what
      it can and cannot do
- [ ] Approve. The assistant reports itself connected.
- [ ] Connections now lists it, with a Disconnect button

### 6. Ask real questions

Ask these in the assistant, and check the answer against the actual course:

- [ ] **"What's due this week?"** — dates come from Canvas records. A wrong date
      here is the failure that loses a student permanently.
- [ ] **"Explain [a concept from a recent lecture]"** — answered from your
      slides, citing a file and page. Open the file and confirm the page.
- [ ] **"What changed in my classes recently?"**
- [ ] **"How busy am I over the next two weeks?"**
- [ ] **"What is the capital of France?"** — it should decline to answer from
      your course material rather than dredging up an unrelated passage.

### 7. Money and exit

- [ ] Connections → Plan shows the right tier
- [ ] If Stripe is configured: upgrade with a test card, confirm the tier flips,
      then cancel in the portal and confirm it flips back
- [ ] Disconnect the assistant, then ask it a question: it should fail
- [ ] Sign out in the extension, then check Connections: the browser is gone
- [ ] **On a throwaway account only**: delete the account and confirm the data
      is gone

## When something fails

The automated run names the stage. For the manual half:

| symptom | look at |
|---|---|
| popup stuck signed out after approving | service worker alarm, `background.js` |
| sync finds no courses | you are not signed in to Canvas in that tab |
| files listed but never indexed | `/api/embed/run`, and the plan's file size ceiling |
| assistant connects but answers nothing | `access_status` on the account |
| wrong dates | the router sent a deadline question to material search |
