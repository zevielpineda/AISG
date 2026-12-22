// Run with: npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

globalThis.window = globalThis;
for (const f of ["js/lookup.js", "data/zips.js", "data/members.js", "data/districts-119.js", "data/districts-120.js"]) {
  require(path.join(__dirname, "..", f));
}
const L = Lookup;
const members = L.normalize(MEMBERS.members, MEMBERS.contactPages);
const NOW = Date.parse("2026-12-21T12:00:00Z");
const ids = (t) => t.objects.districts.geometries.map((g) => g.properties.id);

test("ZIP codes resolve to the right state and district", () => {
  assert.ok(L.districtsForZip(ZIPS, "02139", 119).includes("MA-7"));
  assert.ok(L.districtsForZip(ZIPS, "78520", 119).includes("TX-34"));
  assert.deepEqual(L.districtsForZip(ZIPS, "82001", 119), ["WY-0"]);
  assert.deepEqual(L.districtsForZip(ZIPS, "20001", 119), ["DC-0"]);
  assert.deepEqual(L.districtsForZip(ZIPS, "00901", 119), ["PR-0"]);
  assert.deepEqual(L.districtsForZip(ZIPS, "00000", 119), []);
});

test("every district in the ZIP table exists on its map, and the reverse", () => {
  const map119 = new Set(ids(DISTRICTS_119));
  const map120 = new Set([...map119].filter((d) => !ZIPS.redrawn.includes(d.slice(0, 2))).concat(ids(DISTRICTS_120)));
  assert.equal(map119.size, 441); // 435 voting seats + DC + 5 territories
  assert.equal(map120.size, 441);
  for (const [n, map] of [[119, map119], [120, map120]]) {
    const seen = new Set(Object.keys(ZIPS[119]).flatMap((z) => L.districtsForZip(ZIPS, z, n)));
    assert.deepEqual([...seen].sort(), [...map].sort());
  }
});

test("officials: one House member and two senators", () => {
  const r = L.officials(members, "TX-34", NOW);
  assert.equal(r.house.last, "Gonzalez");
  assert.equal(r.senators.length, 2);
});

test("every state has at most two senators and DC has none", () => {
  for (const s of Object.keys(L.STATES)) {
    const r = L.officials(members, `${s}-0`, NOW);
    assert.ok(r.senators.length <= 2);
    if (!r.hasSenators) assert.equal(r.senators.length, 0);
  }
});

test("an expired list is reported as unknown, not as a vacancy", () => {
  const r = L.officials(members, "TX-34", Date.parse("2027-02-01"));
  assert.equal(r.house, null);
  assert.equal(r.houseKnown, false);
});

test("the map changes at noon Eastern on January 3, 2027", () => {
  assert.equal(L.congressOn(Date.parse("2027-01-03T16:59:59Z")), 119);
  assert.equal(L.congressOn(Date.parse("2027-01-03T17:00:00Z")), 120);
});

test("every member has a web address to write to", () => {
  assert.deepEqual(members.filter((m) => !m.contact).map((m) => m.name), []);
});

test("letters get the right greeting, district and email", () => {
  const { house, senators } = L.officials(members, "TX-34", NOW);
  const body = L.fill("I live in {district}.", "TX-34");
  const text = L.letterFor(house, body, "TX-34", "me@example.com");
  assert.match(text, /^Dear Representative Gonzalez,\n\nI live in Texas's 34th district\./);
  assert.match(text, /me@example\.com$/);
  assert.match(L.letterFor(senators[0], body, "TX-34", "a@b.co"), /^Dear Senator /);
});

test("district names", () => {
  assert.equal(L.districtName("NY-11"), "New York's 11th district");
  assert.equal(L.districtName("CA-22"), "California's 22nd district");
  assert.equal(L.districtName("WY-0"), "Wyoming (one district)");
});
