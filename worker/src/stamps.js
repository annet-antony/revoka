// Revoka Stamps: a signed date on another site's record, from its fingerprint alone.
// Spec: docs/spec-stamps.md
//
//   POST /stamps               { fingerprint }  -> the stamp; the first one for a record stands
//   GET  /stamps/:fingerprint                   -> the stamp, or 404 when there is none
import { cleanFingerprint } from "../../packages/revoka-js/src/stamps.js";
import { askLedger } from "./limits.js";

const problem = (status, error) => ({ status, body: { ok: false, error } });

export async function handleStamps(request, path, env, { issuer, now, readJson }) {
  const create = path === "/stamps" && request.method === "POST";
  if (!create && request.method !== "GET") return problem(404, "Not found.");
  const fingerprint = cleanFingerprint(create ? (await readJson())?.fingerprint : path.slice("/stamps/".length));
  if (!fingerprint) return problem(400, "fingerprint must be the record's SHA-256: 64 hex digits. Never send the record itself.");
  return askLedger(env, `stamp:${fingerprint}`, create ? "stampSet" : "stampGet", { fingerprint, issuer }, now);
}
