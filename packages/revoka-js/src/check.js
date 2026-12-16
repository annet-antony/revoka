// Revoka Check: the receiving site calls back to the agent's official domain
// (https://<iss>/.well-known/revoka.json) or a NANDA record to fetch its public keys.
// Spec: docs/spec-check.md

/** TODO: fetch + cache the agent's JWKS. Reject non-https, redirects to other hosts, and stale keys. */
export async function resolveAgentKeys(_iss, _fetchImpl = fetch) {
  throw new Error('TODO: resolveAgentKeys');
}
