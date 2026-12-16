# @revoka/core

Core library. Must run in browsers, Node 20+ and Cloudflare Workers, so use only
Web Crypto (`globalThis.crypto`) and `jose`. No Node-only APIs (`fs`, `Buffer`).

TODO (Day 2): `npm i jose ajv ajv-formats -w @revoka/core`
