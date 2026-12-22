// The map: draws states and districts, handles zoom, and reports clicks.
(function () {
  "use strict";
  const W = 975, H = 610, MAX_ZOOM = 220;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const stateOf = (f) => f.id.slice(0, 2);

  /** Four tints so that no two neighbouring states match, as in a printed atlas. */
  function fourColor(topology) {
    const geoms = topology.objects.districts.geometries;
    const near = {};
    topojson.neighbors(geoms).forEach((list, i) => {
      const a = geoms[i].properties.id.slice(0, 2);
      near[a] = near[a] || new Set();
      for (const j of list) {
        const b = geoms[j].properties.id.slice(0, 2);
        if (a !== b) near[a].add(b);
      }
    });
    const color = {};
    const options = (s) => [0, 1, 2, 3].filter((c) => ![...near[s]].some((n) => color[n] === c));
    (function solve() {
      const open = Object.keys(near).filter((s) => !(s in color));
      if (!open.length) return true;
      // Most constrained state first.
      const s = open.sort((a, b) => options(a).length - options(b).length || near[b].size - near[a].size)[0];
      const choices = options(s);
      // Vary the first choice so isolated states don't all share one tint.
      choices.sort((x, y) => ((x + s.charCodeAt(1)) % 4) - ((y + s.charCodeAt(1)) % 4));
      for (const c of choices) {
        color[s] = c;
        if (solve()) return true;
        delete color[s];
      }
      return false;
    })();
    return color;
  }

  window.createMap = function (svgNode, { topo119, topo120, redrawn, onState, onDistrict }) {
    const read = (topo) => topojson.feature(topo, topo.objects.districts).features
      .map((f) => ({ ...f, id: f.properties.id }));
    const current = read(topo119);
    const sets = {
      119: current,
      120: current.filter((f) => !redrawn.includes(stateOf(f))).concat(read(topo120)),
    };
    const tint = fourColor(topo119);
    const path = d3.geoPath(d3.geoAlbersUsa().scale(1300).translate([W / 2, H / 2]));

    const svg = d3.select(svgNode).attr("viewBox", `0 0 ${W} ${H}`);
    const world = svg.append("g");
    const districts = world.append("g").attr("class", "districts");
    world.append("path").attr("class", "state-lines")
      .attr("d", path(topojson.mesh(topo119, topo119.objects.districts,
        (a, b) => a === b || a.properties.id.slice(0, 2) !== b.properties.id.slice(0, 2))));
    const outline = world.append("path").attr("class", "outline");
    const labels = world.append("g").attr("class", "labels");

    let shapes = [], focus = null, chosen = new Set(), scale = 1;

    const zoom = d3.zoom().scaleExtent([1, MAX_ZOOM]).translateExtent([[0, 0], [W, H]])
      .on("zoom", (e) => {
        world.attr("transform", e.transform);
        scale = e.transform.k;
        placeLabels();
      });
    svg.call(zoom).on("dblclick.zoom", null);

    // Labels keep a constant on-screen size and hide where a district is too small for one.
    function placeLabels() {
      const px = (svgNode.clientWidth / W || 1) * scale;
      labels.selectAll("text")
        .attr("font-size", 13 / px)
        .attr("display", (d) => (Math.min(d.w, d.h) * px > 20 ? null : "none"));
    }

    function bounds(ids) {
      const box = [[Infinity, Infinity], [-Infinity, -Infinity]];
      for (const s of shapes) {
        if (!s.d || !ids(s.f)) continue;
        box[0] = [Math.min(box[0][0], s.box[0][0]), Math.min(box[0][1], s.box[0][1])];
        box[1] = [Math.max(box[1][0], s.box[1][0]), Math.max(box[1][1], s.box[1][1])];
      }
      return box[0][0] === Infinity ? null : box;
    }

    function moveTo(transform) {
      const target = still.matches ? svg : svg.transition().duration(650);
      target.call(zoom.transform, transform);
    }

    function fit(box, pad) {
      if (!box) return;
      const [[x0, y0], [x1, y1]] = box;
      const k = Math.min(MAX_ZOOM, pad / Math.max((x1 - x0) / W, (y1 - y0) / H));
      moveTo(d3.zoomIdentity.translate(W / 2, H / 2).scale(Math.max(1, k))
        .translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
    }

    function paint() {
      districts.selectAll("path")
        .classed("dim", (s) => focus && stateOf(s.f) !== focus)
        .classed("chosen", (s) => chosen.has(s.f.id));
      outline.attr("d", shapes.filter((s) => chosen.has(s.f.id)).map((s) => s.d).join("") || null);
      const named = shapes.filter((s) => s.d && stateOf(s.f) === focus && !s.f.id.endsWith("-0"))
        .map((s) => ({
          id: s.f.id, at: path.centroid(s.f),
          w: s.box[1][0] - s.box[0][0], h: s.box[1][1] - s.box[0][1],
        }));
      labels.selectAll("text").data(named, (d) => d.id).join("text")
        .attr("x", (d) => d.at[0]).attr("y", (d) => d.at[1]).attr("dy", "0.35em")
        .classed("on-chosen", (d) => chosen.has(d.id))
        .text((d) => d.id.slice(3));
      placeLabels();
    }

    const api = {
      setCongress(congress) {
        shapes = sets[congress].map((f) => ({ f, d: path(f), box: path.bounds(f) }));
        labels.selectAll("text").remove();
        districts.selectAll("path").data(shapes, (s) => s.f.id).join("path")
          .attr("d", (s) => s.d)
          .attr("class", (s) => `tint-${tint[stateOf(s.f)]}`)
          .on("click", (_, s) => {
            const state = stateOf(s.f);
            if (focus === state || s.f.id.endsWith("-0")) onDistrict(s.f.id);
            else onState(state);
          })
          .selectAll("title").data((s) => [s]).join("title")
          .text((s) => Lookup.districtName(s.f.id));
        paint();
      },
      districtsIn: (state) => shapes.map((s) => s.f.id).filter((id) => id.startsWith(state))
        .sort((a, b) => a.slice(3) - b.slice(3)),
      showState(state) {
        focus = state;
        chosen = new Set();
        paint();
        fit(bounds((f) => stateOf(f) === state), 0.86);
      },
      /** Highlight one or more districts. Zooms unless told to stay put. */
      showDistricts(ids, { stay = false } = {}) {
        focus = ids[0].slice(0, 2);
        chosen = new Set(ids);
        paint();
        if (!stay) fit(bounds((f) => chosen.has(f.id)), 0.6);
      },
      reset() {
        focus = null;
        chosen = new Set();
        paint();
        moveTo(d3.zoomIdentity);
      },
      zoomBy: (k) => (still.matches ? svg : svg.transition().duration(200)).call(zoom.scaleBy, k),
    };
    new ResizeObserver(placeLabels).observe(svgNode);
    return api;
  };
})();
