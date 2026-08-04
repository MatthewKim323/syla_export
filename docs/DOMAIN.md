# MOVING TO usesyla.app

The app is mostly domain-agnostic already: `layout.tsx` reads
`NEXT_PUBLIC_SITE_URL`, and the MCP URL shown on Connections is built from the
request's own host, so a student who signs in at the new domain is handed the
new domain. Two files in the extension hardcode the old host, and those are the
only real work.

**Do this in order.** The extension must keep reaching a host that exists, and a
student's assistant connection points at whatever host they set it up on.

---

## 1. Point the domain at Vercel

**Vercel → syla → Settings → Domains → Add** `usesyla.app`.

Cloudflare is the registrar, so add the records it gives you there. Both hosts
serve the same deployment afterwards, which is what makes the rest of this
safe: nothing breaks at any step because the old host never stops working.

Add `www.usesyla.app` too and let Vercel redirect it to the apex.

## 2. Tell the app its own name

```bash
cd apps/web
vercel env add NEXT_PUBLIC_SITE_URL production   # https://usesyla.app
```

This only affects absolute URLs in metadata: Open Graph images, the canonical
URL, anything a link preview reads. Without it, a link to usesyla.app shared in
a group chat renders a card pointing at the vercel.app host.

Redeploy from the repo root, never from `apps/web`:

```bash
cd /Users/matthewkim/dev/syla && vercel deploy --prod --yes
```

## 3. Move the extension

Both files, together:

- `apps/extension/config.js` → `SYLA_API = "https://usesyla.app"`
- `apps/extension/manifest.json` → add `https://usesyla.app/*` to
  `host_permissions`

**Add, do not replace, in the manifest.** Keeping the old host means an already
installed extension whose service worker has not restarted keeps working, and a
student who has not updated is not broken by a change they never saw. Drop the
old entry a release or two later.

## 4. Existing assistant connections

A connection stores the URL it was created with, so anything set up against
`syla-nine.vercel.app` keeps talking to that host. That host still serves, so
nothing breaks, but the connection is pinned to an address that will eventually
go away.

Only Matt's connections exist today, so the honest fix is to remove and re-add
them from Connections once the new domain is live, rather than building a
migration for one person.

## 5. The listing and the policy

- Chrome Web Store: privacy policy URL, homepage URL, and the host permission
  justification all name the old host. Update them before submitting, because
  changing a declared host after review means another review.
- `docs/CHROME_STORE.md` has the old host in three places.
- The privacy policy contact address is still `founders@kalilabs.ai`, which is a
  different company's domain. Swap it for the Syla address once that exists.

## 6. What not to do

Do not put the dashboard on a subdomain. It was considered and rejected: the
extension's API host, the MCP URL a student pastes into ChatGPT, the OAuth
redirect URIs, and the store listing would all name a different host than the
marketing site, which is four things to keep in sync plus a cookie-domain
question, for no benefit a student would ever notice.

`usesyla.app/` is the landing page. `usesyla.app/home` is the dashboard. One
origin, one cookie, one thing to type.
