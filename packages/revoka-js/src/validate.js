// JSON Schema validation with Ajv (draft 2020-12).
// TODO: import Ajv2020 from 'ajv/dist/2020.js' and compile schemas/*.schema.json.
// Note: Cloudflare Workers disallow runtime code generation, so for the Worker
// use Ajv standalone (precompiled) validators. Decide this on Day 2.

export function validate(_schemaName, _data) {
  throw new Error('TODO: validate');
}
