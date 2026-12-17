import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readFile, readdir } from "node:fs/promises";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

// 1. Load every schemas/*.schema.json.
const validators = {};
for (const file of await readdir("schemas")) {
  if (!file.endsWith(".schema.json")) continue;
  const name = file.replace(".schema.json", "");
  const schema = JSON.parse(await readFile(`schemas/${file}`, "utf8"));
  validators[name] = ajv.compile(schema);
}

// 2. Check each example; "intent.railco.json" uses the "intent" schema.
let failed = 0;
for (const file of await readdir("schemas/examples")) {
  if (!file.endsWith(".json")) continue;
  const name = file.split(".")[0];
  const validate = validators[name];
  if (!validate) { console.log(`SKIP ${file}: no schemas/${name}.schema.json`); continue; }
  const data = JSON.parse(await readFile(`schemas/examples/${file}`, "utf8"));
  if (validate(data)) {
    console.log(`PASS ${file}`);
  } else {
    failed++;
    console.log(`FAIL ${file}`);
    for (const err of validate.errors) console.log(`     ${err.instancePath || "(top)"} ${err.message}`);
  }
}

// 3. Exit code 1 on any failure, so CI goes red.
process.exit(failed ? 1 : 0);