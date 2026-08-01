// Where the extension talks to Syla. Kept in one file so the dev/prod switch is
// a single edit until there is a real build step.
//
// Point at localhost while developing against a local server; production is the
// deployed control plane. Both are listed in manifest host_permissions.
globalThis.SYLA_API = "https://syla-nine.vercel.app";
// globalThis.SYLA_API = "http://localhost:3000";
