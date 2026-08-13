/**
 * The assistants a student can point at Syla.
 *
 * Syla speaks MCP over Streamable HTTP with OAuth 2.1 and dynamic client
 * registration, which means the list below is not a set of integrations anybody
 * built. There is one endpoint and one protocol implementation; every client
 * here reaches it the same way, and a client that does not appear is almost
 * certainly still supported.
 *
 * That is exactly why this file exists. For most of Syla's life the interface
 * said "ChatGPT" and nothing else, so a student using Claude had no way to know
 * the thing already worked for them. The capability was shipped and the
 * knowledge of it was not, which is indistinguishable from not having built it.
 *
 * Kept as data rather than markup so the dashboard and the documentation render
 * the same steps, and so adding a client is one entry rather than one entry per
 * surface that lists them.
 */

export type ClientKey = "chatgpt" | "claude" | "cursor" | "other";

export interface AssistantClient {
  key: ClientKey;
  /** What the student calls it. */
  name: string;
  /** One line on who this is for, shown under the name. */
  note: string;
  /**
   * What a student actually has to do, in order.
   *
   * Written as physical steps rather than concepts. Somebody following this has
   * the settings screen open in another tab and wants to know where to click,
   * not what dynamic client registration is.
   */
  steps: string[];
  /**
   * Stated plainly because it is the single most common reason setup fails, and
   * failing for this reason looks identical to Syla being broken.
   */
  requires?: string;
}

/**
 * The fallback, declared before the list so it can be referenced by name rather
 * than reached for by index.
 *
 * `ASSISTANT_CLIENTS[length - 1]` made the fallback depend on nobody ever
 * appending an entry after it, and under `noUncheckedIndexedAccess` it is not
 * even provably defined. Both problems disappear when the thing has a name.
 */
const GENERIC_CLIENT: AssistantClient = {
  key: "other",
  name: "Anything else",
  note: "Any client that speaks MCP over HTTP.",
  steps: [
    "Add Syla as a remote MCP server using the URL above.",
    "Choose the HTTP or Streamable HTTP transport, not a local command.",
    "The client registers itself and sends you to Syla to approve. There is no API key to paste and no secret in the URL.",
    "If the client cannot do a browser sign-in, use an agent token instead. See the developer documentation.",
  ],
};

/**
 * Ordered by how many students will pick each one, not alphabetically. The
 * first entry is the default the interface should preselect.
 */
export const ASSISTANT_CLIENTS: AssistantClient[] = [
  {
    key: "chatgpt",
    name: "ChatGPT",
    note: "What most students already have open.",
    requires: "A paid ChatGPT plan. Custom connectors are not available on the free tier.",
    steps: [
      "Open ChatGPT and go to Settings, then Connectors.",
      "Choose Create, or Add custom connector.",
      "Paste the Syla URL above and continue.",
      "ChatGPT sends you to Syla to approve the connection. Approve it.",
      "Start a new chat and ask what is due this week.",
    ],
  },
  {
    key: "claude",
    name: "Claude",
    note: "Works today. Same endpoint, nothing extra to install.",
    requires: "A paid Claude plan. Custom connectors are not available on the free tier.",
    steps: [
      "Open Claude and go to Settings, then Connectors.",
      "Choose Add custom connector.",
      "Paste the Syla URL above and continue.",
      "Claude sends you to Syla to approve the connection. Approve it.",
      "Start a new chat and ask what is due this week.",
    ],
  },
  {
    key: "cursor",
    name: "Cursor",
    note: "For coursework that lives in a repository.",
    steps: [
      "Open Cursor's settings and find MCP.",
      "Add a new MCP server, choosing the remote or URL option rather than a command.",
      "Paste the Syla URL above.",
      "Cursor opens a browser window to approve the connection. Approve it.",
    ],
  },
  GENERIC_CLIENT,
];

/** Look one up, falling back to the generic instructions rather than throwing. */
export function assistantClient(key: string): AssistantClient {
  return ASSISTANT_CLIENTS.find((client) => client.key === key) ?? GENERIC_CLIENT;
}
