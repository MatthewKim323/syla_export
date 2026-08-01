// Where the extension talks to Syla. Kept in one file so the dev/prod switch is
// a single edit.
//
// Point at localhost while developing against a local server; production is the
// deployed control plane. Both are listed in manifest host_permissions.
//
// build.sh replaces this file and strips the localhost host permission when
// packaging for the Chrome Web Store, so neither ships. Do not hand-edit the
// manifest before submitting: run build.sh.
globalThis.SYLA_API = "https://syla-nine.vercel.app";
// globalThis.SYLA_API = "http://localhost:3000";
