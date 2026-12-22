// Page logic: search, the results panel, and the email steps.
(function () {
  "use strict";
  const L = window.Lookup;
  const LIVE_MEMBERS = "https://unitedstates.github.io/congress-legislators/legislators-current.json";
  const PHOTO = (id) => `https://unitedstates.github.io/images/congress/225x275/${id}.jpg`;
  const HOUSE_LOOKUP = "https://www.house.gov/representatives/find-your-representative";

  const $ = (id) => document.getElementById(id);
  const panel = $("panel");
  const today = L.congressOn(Date.now());
  let congress = today;
  let members = L.normalize(MEMBERS.members, MEMBERS.contactPages);
  let view = { name: "start" };

  /** Build an element. Text always goes through textContent, never HTML. */
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
    node.append(...children.filter((c) => c != null && c !== false));
    return node;
  }
  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);

  const map = createMap($("map"), {
    topo119: DISTRICTS_119, topo120: DISTRICTS_120, redrawn: ZIPS.redrawn,
    onState: chooseState,
    onDistrict: (id) => chooseDistrict(id, { stay: true }),
  });

  // ---- choosing a place ----

  function chooseState(state) {
    const ids = map.districtsIn(state);
    if (ids.length === 1) return chooseDistrict(ids[0]);
    map.showState(state);
    show({ name: "state", state, ids });
  }

  function chooseDistrict(id, options) {
    map.showDistricts([id], options);
    show({ name: "district", id });
  }

  function chooseZip(zip) {
    const ids = L.districtsForZip(ZIPS, zip, congress);
    $("zip-error").textContent = "";
    if (!ids.length) {
      $("zip-error").textContent =
        `No district found for ${zip}. Check the number. PO box ZIP codes aren't on the map, so try your street's ZIP code or pick your state.`;
      return;
    }
    if (ids.length === 1) return chooseDistrict(ids[0]);
    map.showDistricts(ids);
    show({ name: "zip", zip, ids });
  }

  function reset() {
    map.reset();
    $("zip").value = "";
    $("zip-error").textContent = "";
    show({ name: "start" });
  }

  // ---- panel ----

  function show(next) {
    view = next;
    $("state").value = next.state || (next.id || (next.ids && next.ids[0]) || "").slice(0, 2);
    render();
    panel.scrollTop = 0;
  }

  function render() {
    const draw = { start, state: stateView, zip: zipView, district: districtView, letters: lettersView };
    panel.replaceChildren(...draw[view.name]().filter(Boolean));
  }

  function start() {
    return [
      el("h2", {}, "Find your district"),
      el("p", {}, "Enter your ZIP code above, or click your state on the map and then your district."),
      el("p", {}, "You'll see your representative and senators, and can write to them about AI."),
    ];
  }

  const districtList = (ids) => el("ul", { className: "district-list" }, ...ids.map((id) =>
    el("li", {}, el("button", { type: "button", onclick: () => chooseDistrict(id) }, L.districtName(id)))));

  function stateView() {
    return [
      el("h2", {}, L.STATES[view.state]),
      el("p", {}, "Click your district on the map, or pick it here."),
      districtList(view.ids),
    ];
  }

  function zipView() {
    return [
      el("h2", {}, `${view.zip} covers ${view.ids.length} districts`),
      el("p", {}, "Pick yours. They're listed with the largest share of the ZIP code's land first."),
      districtList(view.ids),
      // house.gov only knows the districts in force today.
      congress === today && el("p", {}, "Not sure? ", link(HOUSE_LOOKUP, "Check your street address on house.gov"), "."),
    ];
  }

  function facts(m) {
    return el("div", { className: "facts" },
      el("strong", {}, m.name),
      el("span", {}, `${L.title(m)}, ${m.party}`),
      m.phone && el("a", { href: `tel:+1${m.phone.replace(/\D/g, "")}` }, m.phone),
      m.site && link(m.site, "Website"));
  }

  function photo(m) {
    return el("img", { src: PHOTO(m.id), alt: "", width: 60, height: 73, loading: "lazy",
      onerror() { this.style.visibility = "hidden"; } });
  }

  function districtView() {
    const { id } = view;
    const { state } = L.split(id);
    const heading = el("h2", {}, L.districtName(id));
    const back = map.districtsIn(state).length > 1 &&
      el("button", { type: "button", className: "plain", onclick: () => chooseState(state) },
        `All ${L.STATES[state]} districts`);

    if (congress !== today) {
      return [heading,
        el("p", {}, `These lines take effect on January 3, 2027. The ${L.houseTitle(state).toLowerCase()} elected under them takes office that day.`),
        el("p", {}, "To see who represents you now, switch back to the current districts."), back];
    }

    const now = L.officials(members, id, Date.now());
    const people = [now.house, ...now.senators].filter(Boolean);
    const notes = [];
    if (!now.house) {
      notes.push(el("p", { className: "note" }, now.houseKnown
        ? "This House seat is vacant right now."
        : "The list of new House members hasn't loaded. Check your connection and reload, or ",
        now.houseKnown ? null : link(HOUSE_LOOKUP, "look them up on house.gov")));
    }
    if (!now.hasSenators) notes.push(el("p", { className: "note" }, `${L.STATES[state]} has no senators.`));
    else if (now.senators.length < 2) notes.push(el("p", { className: "note" }, "A Senate seat for this state is vacant, or the member list is out of date."));
    if (!people.length) return [heading, ...notes, back];

    const picked = new Set(view.picked || people.map((m) => m.id));
    const email = el("input", { type: "email", id: "email", required: true, autocomplete: "email", value: view.email || "" });
    const error = el("p", { className: "error", role: "alert" });
    const form = el("form", {
      onsubmit(e) {
        e.preventDefault();
        const to = people.filter((m) => form.elements[m.id].checked);
        if (!to.length) { error.textContent = "Tick at least one person to write to."; return; }
        show({ name: "letters", id, to, email: email.value.trim(), body: L.fill(LETTER.body, id), opened: new Set() });
        panel.querySelector("h2").focus();
      },
    },
      el("fieldset", {},
        el("legend", {}, "Would you like to email your representatives about AI? Tick who to write to."),
        ...people.map((m) => el("div", { className: "person" },
          el("input", { type: "checkbox", id: m.id, name: m.id, checked: picked.has(m.id), "aria-label": `Write to ${m.name}` }),
          el("label", { htmlFor: m.id }, photo(m)), facts(m)))),
      el("label", { htmlFor: "email" }, "Your email address"),
      el("p", { className: "hint", id: "email-hint" }, "It goes at the end of your letter so they can reply. This page doesn't store it or send it anywhere."),
      email, error,
      el("button", { type: "submit" }, "Write my emails"));
    return [heading, ...notes, form, back];
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const box = el("textarea", { value: text });
      document.body.append(box);
      box.select();
      const ok = document.execCommand("copy");
      box.remove();
      return ok;
    }
  }

  function lettersView() {
    const { id, to, email } = view;
    const ready = LETTER.ready;
    const status = el("p", { role: "status", className: "status" });
    const editor = el("textarea", { id: "body", rows: 12, value: view.body, oninput() { view.body = this.value; } });

    const rows = to.map((m) => {
      const button = el("button", {
        type: "button",
        async onclick() {
          const copied = ready && await copy(L.letterFor(m, view.body, id, email));
          window.open(m.contact, "_blank", "noopener");
          view.opened.add(m.id);
          button.textContent = "Open again";
          status.textContent = !ready ? `Opened ${m.name}'s contact page.`
            : copied ? `Letter to ${m.name} copied. Paste it into the message box on their page.`
              : "Your browser blocked copying. Select the letter above and copy it by hand.";
        },
      }, view.opened.has(m.id) ? "Open again" : ready ? "Copy letter and open form" : "Open contact form");
      return el("li", {}, el("span", {}, `${L.title(m)} ${m.last}`), button,
        !m.site && el("p", { className: "hint" }, "No website listed for them yet, so this opens the official directory."));
    });

    return [
      el("h2", { tabIndex: -1 }, "Your letter"),
      !ready && el("p", { className: "note" }, "The AI letter hasn't been written yet. This is placeholder text, so it won't be copied."),
      el("p", {}, "Subject: ", el("strong", {}, L.fill(LETTER.subject, id))),
      el("label", { htmlFor: "body" }, "Message"),
      el("p", { className: "hint" }, "Edit it if you like. Each copy gets its own greeting and ends with your district and email address."),
      editor,
      el("h3", {}, "Send it"),
      el("p", {}, "Members of Congress take email through a form on their own website. Open each one, paste your letter and submit it. Most ask for your name and street address to confirm you live there."),
      el("ul", { className: "send-list" }, ...rows),
      status,
      el("button", { type: "button", className: "plain",
        onclick: () => show({ name: "district", id, email, picked: to.map((m) => m.id) }) }, "Change who I'm writing to"),
    ];
  }

  // ---- controls ----

  $("zip-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const zip = $("zip").value.trim().slice(0, 5);
    if (!/^\d{5}$/.test(zip)) {
      $("zip-error").textContent = "Enter a 5-digit ZIP code.";
      return;
    }
    chooseZip(zip);
  });

  for (const [code, name] of Object.entries(L.STATES)) $("state").append(el("option", { value: code }, name));
  $("state").addEventListener("change", (e) => (e.target.value ? chooseState(e.target.value) : reset()));

  $("zoom-in").onclick = () => map.zoomBy(1.8);
  $("zoom-out").onclick = () => map.zoomBy(1 / 1.8);
  $("reset").onclick = reset;

  // Before January 3 people can preview the new lines; afterwards there's only one map.
  if (today === 119) {
    $("congress-picker").hidden = false;
    $("congress").addEventListener("change", (e) => {
      congress = Number(e.target.value);
      map.setCongress(congress);
      reset();
    });
  }

  map.setCongress(congress);
  render();

  // The bundled list works offline; replace it with today's list when we can reach it.
  fetch(LIVE_MEMBERS)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then((raw) => {
      members = L.normalize(raw, MEMBERS.contactPages);
      // Don't redraw under someone who is typing or part-way through a letter.
      if (view.name === "district" && !panel.contains(document.activeElement)) render();
    })
    .catch((e) => console.warn("Using the bundled member list:", e.message));
})();
