// Run with: node --test tests/
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Accents.js is a QML JavaScript library: drop the pragma and load it as CommonJS.
const source = readFileSync(fileURLToPath(new URL("../Accents.js", import.meta.url)), "utf8")
  .replace(/^\.pragma library\s*/, "")
const module = { exports: {} }
new Function("module", source)(module)
const A = module.exports

test("defaults follow the macOS English sets", () => {
  const config = A.parseConfig("")
  assert.deepEqual(config.accents.e, ["è", "é", "ê", "ë", "ē", "ė", "ę"])
  assert.equal(A.letters(config.accents), "aceilnosuyz")
  assert.equal(config.holdDelay, 0)
  assert.equal(config.position, "screen")
})

test("config overrides, disables and validates letters", () => {
  const config = A.parseConfig(JSON.stringify({
    holdDelay: 350.4,
    position: "pointer",
    excludeClasses: ["^steam_app_", 3, ""],
    accents: { e: "éèêë", o: "", k: "ķ", AB: "x", t: 5 }
  }))
  assert.deepEqual(config.accents.e, ["é", "è", "ê", "ë"])
  assert.deepEqual(config.accents.o, [])
  assert.deepEqual(config.accents.k, ["ķ"])
  assert.equal(config.accents.t, undefined)
  assert.equal(A.letters(config.accents), "aceiklnsuyz")
  assert.equal(config.holdDelay, 350)
  assert.equal(config.position, "pointer")
  assert.deepEqual(config.excludeClasses, ["^steam_app_"])
})

test("position accepts screen, window and pointer", () => {
  for (const position of ["screen", "window", "pointer"])
    assert.equal(A.parseConfig(JSON.stringify({ position })).position, position)
})

test("trigger is hold unless set to shortcut", () => {
  assert.equal(A.parseConfig("").trigger, "hold")
  assert.equal(A.parseConfig('{"trigger":"hold"}').trigger, "hold")
  assert.equal(A.parseConfig('{"trigger":"nope"}').trigger, "hold")
  const config = A.parseConfig('{"trigger":"shortcut"}')
  assert.equal(config.trigger, "shortcut")
  assert.match(A.luaConfig(config), /trigger = "shortcut"/)
})

test("broken or hostile config falls back to defaults", () => {
  for (const text of ["{", "[]", "null", "42", '{"holdDelay":-5,"position":"nowhere"}']) {
    const config = A.parseConfig(text)
    assert.equal(A.letters(config.accents), "aceilnosuyz")
    assert.equal(config.holdDelay, 0)
    assert.equal(config.position, "screen")
  }
})

test("uppercase variants drop characters without a single uppercase form", () => {
  const { accents } = A.parseConfig("")
  assert.deepEqual(A.variantsFor(accents, "s", false), ["ß", "ś", "š"])
  assert.deepEqual(A.variantsFor(accents, "s", true), ["Ś", "Š"])
  assert.deepEqual(A.variantsFor(accents, "E", true), ["È", "É", "Ê", "Ë", "Ē", "Ė", "Ę"])
  assert.deepEqual(A.variantsFor(accents, "q", false), [])
})

test("lua config is a quoted, escaped table", () => {
  const config = A.parseConfig(JSON.stringify({ excludeClasses: ['a"b\\c'] }))
  assert.equal(
    A.luaConfig(config),
    '{ letters = "aceilnosuyz", trigger = "hold", hold_delay = 0, position = "screen", exclude_classes = {"a\\"b\\\\c"} }'
  )
  assert.equal(A.luaString("/x/y z/accent-hold.lua"), '"/x/y z/accent-hold.lua"')
})

test("hold events are parsed and validated", () => {
  const event = A.parseEvent('accent-hold>>{"letter":"e","shift":true,"erase":2,"x":10,"y":20,"monitor":"eDP-1"}')
  assert.deepEqual(event, { letter: "e", shift: true, erase: 2, x: 10, y: 20, monitor: "eDP-1" })
  assert.equal(A.parseEvent('accent-hold>>{"letter":"e"}').erase, 1)
  assert.equal(A.parseEvent('other>>{"letter":"e"}'), null)
  assert.equal(A.parseEvent('accent-hold>>{"letter":"ee"}'), null)
  assert.equal(A.parseEvent("accent-hold>>not json"), null)
})

test("numbers run 1 to 9 then 0", () => {
  assert.deepEqual([0, 1, 8, 9].map(A.numberLabel), ["1", "2", "9", "0"])
  assert.deepEqual(["1", "9", "0", "a", "12"].map(A.digitIndex), [0, 8, 9, -1, -1])
})

const tables = {
  roles: { 1: { key: "Escape" }, 2: { key: "Named", name: "BackSpace" }, 10: { key: "Named", name: "End" }, 11: { key: "Left" } },
  keypadDigits: { 10: "1", 11: "4" }
}
const press = (code, text, extra = {}) => A.keyInput({ code, text, keypad: false, scanCode: 0, ...extra }, tables)

test("key input uses the role table, then the typed text", () => {
  assert.deepEqual(press(1, "\u001b"), { key: "Escape" })
  assert.deepEqual(press(2, "\b"), { key: "Named", name: "BackSpace" })
  assert.deepEqual(press(88, "x"), { key: "Text", text: "x" })
  assert.deepEqual(press(99, "\u0001"), { key: "Named" })
  assert.deepEqual(press(99, ""), { key: "Named" })
})

test("number row picks digits by physical key, with Shift or AZERTY", () => {
  assert.deepEqual(press(49, "1", { scanCode: 10 }), { key: "Text", text: "1" })
  assert.deepEqual(press(33, "!", { scanCode: 10 }), { key: "Text", text: "1" })
  assert.deepEqual(press(64, "@", { scanCode: 11 }), { key: "Text", text: "2" })
  assert.deepEqual(press(38, "&", { scanCode: 10 }), { key: "Text", text: "1" })
  assert.deepEqual(press(41, ")", { scanCode: 19 }), { key: "Text", text: "0" })
  // Keys around the number row are not digits.
  assert.deepEqual(press(96, "`", { scanCode: 49 }), { key: "Text", text: "`" })
  assert.deepEqual(press(45, "-", { scanCode: 20 }), { key: "Text", text: "-" })
})

test("numeric keypad picks digits even with NumLock off", () => {
  assert.deepEqual(press(10, "", { keypad: true }), { key: "Text", text: "1" })
  assert.deepEqual(press(11, "", { keypad: true }), { key: "Text", text: "4" })
  // The same keys outside the keypad keep their meaning.
  assert.deepEqual(press(10, ""), { key: "Named", name: "End" })
  assert.deepEqual(press(11, ""), { key: "Left" })
  // NumLock on: the keypad already sends the digit as text.
  assert.deepEqual(press(49, "1", { keypad: true, scanCode: 87 }), { key: "Text", text: "1" })
})

test("popup keys follow the macOS accent menu", () => {
  const none = { count: 7, highlighted: -1 }
  const third = { count: 7, highlighted: 2 }
  const d = (input, state) => A.decideKey(input, state)

  assert.deepEqual(d({ key: "Text", text: "2" }, none), { action: "commit", index: 1 })
  assert.deepEqual(d({ key: "Text", text: "8" }, none), { action: "pass", text: "8" })
  assert.deepEqual(d({ key: "Right" }, none), { action: "highlight", index: 0 })
  assert.deepEqual(d({ key: "Left" }, none), { action: "highlight", index: 6 })
  assert.deepEqual(d({ key: "Tab" }, { count: 7, highlighted: 6 }), { action: "highlight", index: 0 })
  assert.deepEqual(d({ key: "Backtab" }, third), { action: "highlight", index: 1 })
  assert.deepEqual(d({ key: "Return" }, third), { action: "commit", index: 2 })
  assert.deepEqual(d({ key: "Space" }, third), { action: "commit", index: 2 })
  assert.deepEqual(d({ key: "Return" }, none), { action: "pass", keysym: "Return" })
  assert.deepEqual(d({ key: "Space" }, none), { action: "pass", text: " " })
  assert.deepEqual(d({ key: "Escape" }, third), { action: "cancel" })
  assert.deepEqual(d({ key: "Text", text: "x" }, third), { action: "pass", text: "x" })
  assert.deepEqual(d({ key: "Named", name: "BackSpace" }, none), { action: "pass", keysym: "BackSpace" })
  assert.deepEqual(d({ key: "Named" }, none), { action: "cancel" })
  assert.deepEqual(d({ key: "Modifier" }, none), { action: "ignore" })
})

test("typing commands replace the letter or pass the key through", () => {
  assert.deepEqual(A.commitCommand("é"), ["wtype", "-k", "BackSpace", "--", "é"])
  assert.deepEqual(A.commitCommand("é", 2), ["wtype", "-k", "BackSpace", "-k", "BackSpace", "--", "é"])
  assert.deepEqual(A.passCommand({ text: "-" }), ["wtype", "--", "-"])
  assert.deepEqual(A.passCommand({ keysym: "Return" }), ["wtype", "-k", "Return"])
})
