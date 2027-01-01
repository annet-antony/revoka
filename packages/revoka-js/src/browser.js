// Browser entry for revoka-core. esbuild bundles this file (with jose) into one
// ES module that a static page can load without npm. Build: npm run build:browser
export { signLock, verifyLock, withinLock, LOCK_TYPE, LOCK_VERSION } from "./lock.js";
export { issueBond, verifyBond, closeBond, verifyClosure, BOND_VERSION, CLOSURE_VERSION } from "./bonds.js";
export { appendReceipt, verifyChain, hashReceipt, canonicalJson, GENESIS, RECEIPT_VERSION } from "./receipts.js";
export { verifyAttestedLock, resolveKeys, keyFromDoc, lockHash, checkOrigin, WELL_KNOWN } from "./check.js";
export { signStamp, verifyStamp, fingerprintOf, cleanFingerprint, STAMP_VERSION } from "./stamps.js";
export { signFreeze, isFrozen } from "./freeze.js";
export { generateKeyPair, calculateJwkThumbprint, exportJWK, importJWK, decodeJwt } from "jose";
