// Pure functions: ZIP lookup, who holds which seat, and letter text. No page access,
// so tests/ can run them in Node.
(function (root) {
  "use strict";

  const STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
    CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
    HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
    LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
    MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
    NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
    OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
    SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
    VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
    AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands", PR: "Puerto Rico",
    VI: "U.S. Virgin Islands",
  };
  const NO_SENATORS = new Set(["DC", "AS", "GU", "MP", "PR", "VI"]);

  // New members can go a few weeks without a website of their own in the member list.
  const DIRECTORY = {
    rep: "https://www.house.gov/representatives",
    sen: "https://www.senate.gov/senators/senators-contact.htm",
  };

  // Terms begin and end at noon Eastern on January 3.
  const noon = (date) => Date.parse(date + "T17:00:00Z");
  const NEW_CONGRESS = noon("2027-01-03");
  const congressOn = (now) => (now >= NEW_CONGRESS ? 120 : 119);

  function ordinal(n) {
    const tens = n % 100;
    const suffix = tens > 10 && tens < 14 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
    return n + suffix;
  }

  function split(id) {
    const [state, number] = id.split("-");
    return { state, number: Number(number) };
  }

  function districtName(id) {
    const { state, number } = split(id);
    if (number) return `${STATES[state]}'s ${ordinal(number)} district`;
    if (state === "DC") return "Washington, DC";
    return NO_SENATORS.has(state) ? STATES[state] : `${STATES[state]} (one district)`;
  }

  /** District ids for a ZIP, largest share of land first. Empty if the ZIP has no mapped area. */
  function districtsForZip(zips, zip, congress) {
    const found = (congress === 120 && zips[120][zip]) || zips[119][zip];
    return found ? found.split(" ") : [];
  }

  const webUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : null);

  function normalize(raw, contactPages) {
    return raw.map((m) => {
      const t = m.terms[m.terms.length - 1];
      const id = m.id.bioguide;
      return {
        id,
        name: m.name.official_full || `${m.name.first} ${m.name.last}`,
        last: m.name.last,
        senator: t.type === "sen",
        state: t.state,
        district: t.type === "sen" ? null : `${t.state}-${t.district}`,
        party: t.party,
        phone: t.phone,
        start: t.start,
        end: t.end,
        site: webUrl(t.url),
        contact: webUrl(t.contact_form) || webUrl(contactPages[id]) || webUrl(t.url) || DIRECTORY[t.type],
      };
    });
  }

  /**
   * Who represents a district at time `now`.
   * houseKnown is false when the member list has nobody serving in the House at that
   * time, meaning the list is out of date rather than the seat being vacant.
   */
  function officials(members, districtId, now) {
    const serving = members.filter((m) => noon(m.start) <= now && now < noon(m.end));
    const { state } = split(districtId);
    return {
      house: serving.find((m) => m.district === districtId) || null,
      houseKnown: serving.some((m) => !m.senator),
      senators: serving.filter((m) => m.senator && m.state === state),
      hasSenators: !NO_SENATORS.has(state),
    };
  }

  function houseTitle(state) {
    if (state === "PR") return "Resident Commissioner";
    return NO_SENATORS.has(state) ? "Delegate" : "Representative";
  }
  const title = (m) => (m.senator ? "Senator" : houseTitle(m.state));

  function fill(text, districtId) {
    const place = districtName(districtId).replace(" (one district)", "");
    const values = { state: STATES[split(districtId).state], district: place };
    return text.replace(/\{(state|district)\}/g, (_, key) => values[key]);
  }

  function letterFor(member, body, districtId, email) {
    const place = fill("{district}", districtId);
    return `Dear ${title(member)} ${member.last},\n\n${body.trim()}\n\nSincerely,\nA constituent in ${place}\n${email}`;
  }

  root.Lookup = {
    STATES, NEW_CONGRESS, congressOn, split, districtName, districtsForZip, normalize, officials,
    houseTitle, title, fill, letterFor,
  };
})(typeof window === "undefined" ? globalThis : window);
