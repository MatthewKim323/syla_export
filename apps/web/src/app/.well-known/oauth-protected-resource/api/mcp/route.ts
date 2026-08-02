export { GET, OPTIONS } from "../../route";

/**
 * The path-suffixed form of the protected-resource metadata (RFC 9728).
 *
 * The spec forms the metadata URL by inserting the well-known segment before
 * the resource's path, so a resource at /api/mcp is described at
 * /.well-known/oauth-protected-resource/api/mcp. Syla's 401 names the bare
 * path explicitly, which most clients follow, but some construct the suffixed
 * form themselves and never read the header. Serving both costs one re-export
 * and avoids a connection failure whose only symptom is a client saying it
 * could not discover the authorization server.
 */
