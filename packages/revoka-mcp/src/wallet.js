// The local Revoka wallet used by revoka-mcp: one Ed25519 key in a file only this user
// can read (REVOKA_HOME, default ~/.revoka). The agent never sees the private key; it
// can only ask the server to sign, and signing needs the user's confirmation.
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { generateKeyPair, exportJWK, importJWK, calculateJwkThumbprint } from "jose";

export async function loadWallet({ home = process.env.REVOKA_HOME || join(homedir(), ".revoka") } = {}) {
  const file = join(home, "wallet.jwk.json");
  let privateJwk;
  try {
    privateJwk = JSON.parse(await readFile(file, "utf8"));
  } catch {
    const keys = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
    privateJwk = await exportJWK(keys.privateKey);
    await mkdir(home, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify(privateJwk), { mode: 0o600 });
    await chmod(file, 0o600).catch(() => {});
  }
  return walletFromJwk(privateJwk);
}

/** Build a wallet from a private JWK (tests pass one in). */
export async function walletFromJwk(privateJwk) {
  const jwk = { kty: privateJwk.kty, crv: privateJwk.crv, x: privateJwk.x };
  const kid = await calculateJwkThumbprint(jwk);
  const privateKey = await importJWK({ ...privateJwk, alg: "EdDSA" }, "EdDSA");
  return { jwk, kid, privateKey };
}
