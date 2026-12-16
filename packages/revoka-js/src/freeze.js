// Revoka Freeze: one switch that stops every live Lock and Bond for a user.
// State lives in the Worker. Spec: docs/spec-freeze.md

/** TODO: ask the Worker whether `sub` is frozen. Fail CLOSED (treat errors as frozen). */
export async function isFrozen(_workerUrl, _sub, _fetchImpl = fetch) {
  throw new Error('TODO: isFrozen');
}
