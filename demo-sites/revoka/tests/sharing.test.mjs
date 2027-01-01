// A partner's agent gets a shared action only when its name is in the site's agentTools AND
// in an agent's tools. RailCo and the hotel once shared names that were in neither, so their
// agents answered other sites without any live data. These tests keep that from coming back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const SITES = [["revoka", "revoka"], ["railco", "railco"], ["demo-hotel", "lumenlake"]];
const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

for (const [folder, network] of SITES) {
  test(`${network}: the front agent can use every action shared with other sites`, async () => {
    const { registerActions } = await import(`../../${folder}/public/bridge/bridge-actions.js`);
    const shared = [];
    registerActions({ register: (action) => shared.push(action.name) });
    assert.ok(shared.length > 0);
    const manifest = JSON.parse(await read(`${folder}/public/agent-manifest.json`));
    const built = JSON.parse(await read(`${folder}/public/${network}.network.json`));
    const front = built.tools.find((t) => t.name === manifest.networks[0].front_man);
    for (const name of shared) {
      assert.ok(manifest.actions.agentTools.includes(name), `${name} is missing from agentTools`);
      assert.ok(front.tools.includes(`website_${name}`), `${name} is missing from the front agent's tools`);
    }
  });
}

test("RailCo and the hotel use the same guard as the one Revoka publishes", async () => {
  const published = await read("revoka/public/revoka-guard.js");
  for (const site of ["railco", "demo-hotel"]) assert.equal(await read(`${site}/public/js/revoka-guard.js`), published);
});
