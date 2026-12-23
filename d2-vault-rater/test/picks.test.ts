import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The Aegis picks helper lives inside report-template/site.html between PICKS-BEGIN and PICKS-END markers.
const code = readFileSync("report-template/site.html", "utf8").split("// PICKS-BEGIN")[1].split("// PICKS-END")[0];
const { pickList, perkKey } = new Function(`${code}; return { pickList, perkKey };`)() as {
  pickList: (rec: string[], pool: [string, string[]][], rank: (k: string) => number) => string[];
  perkKey: (n: string) => string;
};
const order = ["barrel", "magazine", "perk1", "perk2", "origin"];
const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : 99);

test("Aegis picks come out in column order, once each, with enhanced marks dropped", () => {
  const pool: [string, string[]][] = [["perk2", ["+Rampage", "Frenzy"]], ["barrel", ["Hammer-Forged Rifling", "+Arrowhead Brake"]], ["perk1", ["Rampage", "Outlaw"]]];
  assert.deepEqual(pickList(["rampage", "Arrowhead  Brake", "Frenzy"], pool, rank), ["Arrowhead Brake", "Rampage", "Frenzy"]);
});

test("a pick the pool doesn't list still comes last, and an empty list is fine", () => {
  assert.deepEqual(pickList(["Vorpal Weapon"], [["perk1", ["Outlaw"]]], rank), ["Vorpal Weapon"]);
  assert.deepEqual(pickList([], [["perk1", ["Outlaw"]]], rank), []);
  assert.equal(perkKey("Hip-Fire Grip!"), "hipfiregrip");
});
