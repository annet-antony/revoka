
import { generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";
import { mkdir, writeFile, access } from "node:fs/promises";

const force = process.argv.includes("--force");
// --name issuer writes keys/issuer.*.jwk.json (the Revoka ID signing key). Default: dev.
const nameAt = process.argv.indexOf("--name");
const name = nameAt > 0 ? process.argv[nameAt + 1] : "dev";
if (!/^[a-z0-9-]+$/.test(name || "")) {
  console.error("Use --name with lowercase letters, digits or dashes, like --name issuer.");
  process.exit(1);
}
const privatePath = `keys/${name}.private.jwk.json`;
const publicPath = `keys/${name}.public.jwk.json`;

// 2. Don't overwrite an existing key by accident.
if (!force) {
  try {
    await access(privatePath);
    console.error(`${privatePath} already exists. Use --force to replace it.`);
    process.exit(1);
  } catch {}
}

// 3. Make the keypair.
const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });

// 4. Convert to JWK and give both the same kid.
const publicJwk = await exportJWK(publicKey);
const privateJwk = await exportJWK(privateKey);
const kid = await calculateJwkThumbprint(publicJwk);
for (const jwk of [publicJwk, privateJwk]) {
  Object.assign(jwk, { kid, alg: "EdDSA", use: "sig" });
}

// 5. Save in keys/ (git ignores this folder).
await mkdir("keys", { recursive: true });
await writeFile(privatePath, JSON.stringify(privateJwk, null, 2));
await writeFile(publicPath, JSON.stringify(publicJwk, null, 2));

// 6. Print ONLY the public key.
console.log("Wrote", publicPath, "and", privatePath);
console.log("Public key (safe to share):");
console.log(JSON.stringify(publicJwk, null, 2));