const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const elements = new Map();
class MockElement {
  attachShadow() {
    this.shadowRoot = { innerHTML: "", querySelector: () => null };
  }
}
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "..", "compass-card.js"), "utf8"),
  {
    HTMLElement: MockElement,
    customElements: {
      get: (name) => elements.get(name),
      define: (name, element) => elements.set(name, element),
    },
    window: {},
  }
);
const CompassCard = elements.get("compass-card");

function setup(language = "cs", options = {}) {
  const card = new CompassCard();
  card.setConfig({
    ...CompassCard.getStubConfig(),
    direction_language: language,
    show_sun: true,
    show_moon: true,
    moon_position_entity: "sensor.moon_position",
    ...options,
  });
  return card;
}

function render(card, direction, speed) {
  const states = {
    "sun.sun": { state: "above_horizon", attributes: { azimuth: 150, elevation: 25 } },
    "sensor.moon_position": { state: "ok", attributes: { azimuth: 170, elevation: 10 } },
    "sensor.moon": { state: "full_moon" },
  };
  if (direction !== undefined) states["sensor.wind_direction"] = { state: direction };
  if (speed !== undefined) {
    states["sensor.wind_speed"] = { state: speed, attributes: { unit_of_measurement: "km/h" } };
  }
  card.hass = { states };
  return card.shadowRoot.innerHTML;
}

function value(markup, name) {
  return markup.match(new RegExp('<div class="' + name + '(?: [^"]*)?">([^<]*)</div>'))?.[1];
}
function hasArrow(markup) {
  return markup.includes('<path class="arrow-head"');
}

test("missing, unknown and malformed wind readings use a compact localized fallback", () => {
  for (const [direction, speed] of [
    ["unavailable", "unavailable"], ["unknown", "unknown"], [undefined, undefined],
    ["", ""], ["not a bearing", "NaN"], [null, null], ["constructor", "Infinity"],
  ]) {
    const markup = render(setup(), direction, speed);
    assert.equal(value(markup, "direction"), "—");
    assert.equal(value(markup, "speed"), "");
    assert.equal(value(markup, "subtitle"), "Bez dat");
    assert.equal(hasArrow(markup), false);
    assert.ok(markup.includes('<g class="sun-orbit'));
    assert.ok(markup.includes('<g class="moon-orbit'));
    assert.doesNotMatch(markup, /NaN|undefined/);
  }
  assert.equal(value(render(setup("en"), "unknown", "unknown"), "subtitle"), "No data");
});

test("valid zero speed and north are not treated as missing", () => {
  const markup = render(setup(), "0", "0");
  assert.equal(value(markup, "direction"), "S");
  assert.equal(value(markup, "speed"), "0.0 km/h");
  assert.equal(value(markup, "subtitle"), "0°");
  assert.equal(hasArrow(markup), true);
});

test("direction outage preserves valid speed, but removes the wind arrow", () => {
  const markup = render(setup(), "unavailable", "12,5");
  assert.equal(value(markup, "direction"), "—");
  assert.equal(value(markup, "speed"), "12.5 km/h");
  assert.equal(value(markup, "subtitle"), "Bez směru");
  assert.equal(hasArrow(markup), false);
});

test("speed outage preserves direction and arrow without displaying a speed unit", () => {
  const markup = render(setup(), "NE", "unknown");
  assert.equal(value(markup, "direction"), "SV");
  assert.equal(value(markup, "speed"), "—");
  assert.equal(value(markup, "subtitle"), "45° | Bez rychlosti");
  assert.equal(hasArrow(markup), true);
  assert.equal(value(render(setup("en", { show_degrees: false }), "NE", undefined), "subtitle"), "No speed");
});

test("same card automatically recovers when sensors return", () => {
  const card = setup("en");
  assert.equal(hasArrow(render(card, "unknown", "unavailable")), false);
  const markup = render(card, "270", "7.4");
  assert.equal(value(markup, "direction"), "W");
  assert.equal(value(markup, "speed"), "7.4 km/h");
  assert.equal(value(markup, "subtitle"), "270°");
  assert.equal(hasArrow(markup), true);
});
