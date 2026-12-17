// Browser entry for @revoka/core. esbuild bundles this file (with jose) into one
// ES module that a static page can load without npm. Build: npm run build:browser
export { signLock, verifyLock, withinLock, LOCK_TYPE, LOCK_VERSION } from "./lock.js";
export { generateKeyPair, calculateJwkThumbprint, exportJWK, decodeJwt } from "jose";
