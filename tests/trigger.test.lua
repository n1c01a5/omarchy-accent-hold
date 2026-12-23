-- Run with: lua tests/trigger.test.lua
-- Drives hypr/accent-hold.lua with a fake Hyprland API and a fake clock.

local SPACE, SHIFT, SUPER, E, X, ONE = 65, 50, 133, 26, 53, 10
local KEYSYMS = {
  [SPACE] = "space", [SHIFT] = "Shift_L", [SUPER] = "Super_L", [E] = "e", [X] = "x", [ONE] = "1",
}

local now, down, binds, on_key, timer, events

local function advance(ms)
  local target = now + ms
  while timer.enabled and timer.due <= target do
    now = timer.due
    timer.due = now + timer.timeout
    timer.callback()
  end
  now = target
end

-- As Hyprland does: the key event first, then the pressed keys and the binds.
-- A released key still counts as down during its own key event.
local function press(code)
  on_key(code, now, 1)
  down[KEYSYMS[code]] = true
  if binds[KEYSYMS[code]] then binds[KEYSYMS[code]]() end
end

local function release(code)
  on_key(code, now, 0)
  down[KEYSYMS[code]] = nil
end

local function load_plugin(config)
  now, down, binds, events = 0, {}, {}, {}
  _G.__accent_hold = nil
  _G.__accent_hold_config = config
  config.letters = "e"
  _G.hl = {
    get_config = function() return 600 end,
    is_key_down = function(key) return down[key] == true end,
    get_active_window = function() return { class = "foot", at = { 0, 0 }, size = { 10, 10 } } end,
    on = function(_, callback)
      on_key = callback
      return { remove = function() on_key = nil end }
    end,
    bind = function(key, callback)
      binds[key] = callback
      return { remove = function() binds[key] = nil end }
    end,
    timer = function(callback)
      timer = { callback = callback, enabled = true, timeout = 1000, due = 1000 }
      function timer:set_enabled(enabled) self.enabled = enabled end
      function timer:set_timeout(ms) self.timeout, self.due, self.enabled = ms, now + ms, true end
      return timer
    end,
    dispatch = function(event) table.insert(events, event) end,
    dsp = { event = function(data) return data end },
  }
  dofile((arg[0]:match("^(.*)/tests/") or ".") .. "/hypr/accent-hold.lua")
end

local passed = 0
local function test(name, config, opened, steps)
  load_plugin(config)
  steps()
  assert(#events == opened, ("%s: expected %d popups, got %d"):format(name, opened, #events))
  _G.__accent_hold.stop()
  assert(next(binds) == nil and on_key == nil, name .. ": stop() left something behind")
  passed = passed + 1
end

local function has(text) assert(events[1]:find(text, 1, true), events[1] .. " lacks " .. text) end

local hold = function() return { trigger = "hold" } end
local shortcut = function() return { trigger = "shortcut" } end

test("holding a letter opens the popup", hold(), 1, function()
  press(E); advance(539); assert(#events == 0); advance(1); release(E); has('"erase":1')
end)
test("a tap does not", hold(), 0, function() press(E); advance(50); release(E); advance(1000) end)
test("space + letter does nothing with the hold trigger", hold(), 0, function()
  press(SPACE); press(E); release(E); release(SPACE); advance(1000)
end)

test("space + letter opens the popup when the letter comes up", shortcut(), 1, function()
  press(SPACE); advance(80); press(E); advance(60); assert(#events == 0)
  release(E); has('"erase":2'); has('"shift":false'); release(SPACE); advance(1000)
end)
test("keeping both down opens it once, before the letter repeats", shortcut(), 1, function()
  press(SPACE); advance(500); press(E); advance(540); assert(#events == 1)
  release(E); release(SPACE); advance(1000)
end)
test("holding a letter alone does nothing", shortcut(), 0, function() press(E); advance(2000); release(E) end)
test("typing overlap does nothing", shortcut(), 0, function()
  press(SPACE); advance(60); press(E); advance(30); release(SPACE); advance(40); release(E); advance(1000)
end)
test("shift is allowed between space and the letter", shortcut(), 1, function()
  press(SPACE); press(SHIFT); press(E); release(E); has('"shift":true')
end)
test("another key in between cancels", shortcut(), 0, function()
  press(SPACE); press(X); release(X); press(E); release(E); release(SPACE)
end)
test("another key during the letter cancels", shortcut(), 0, function()
  press(SPACE); press(E); press(X); release(E); release(X); release(SPACE); advance(1000)
end)
test("holding space until it repeats cancels", shortcut(), 0, function()
  press(SPACE); advance(540); press(E); release(E); release(SPACE)
end)
test("super + space + letter does nothing", shortcut(), 0, function()
  press(SUPER); press(SPACE); press(E); release(E); release(SPACE); release(SUPER)
end)
test("holdDelay does not shorten the shortcut", { trigger = "shortcut", hold_delay = 120 }, 1, function()
  press(SPACE); advance(300); press(E); release(E)
end)
test("excluded windows stay excluded", { trigger = "shortcut", exclude_classes = { "^foot$" } }, 0, function()
  press(SPACE); press(E); release(E)
end)
-- fcitx5 sends every key a second time, possibly a little late.
test("keys repeated by the input method do not cancel", shortcut(), 1, function()
  press(SPACE); press(E); on_key(SPACE, now, 1); on_key(E, now, 1); release(E)
  on_key(E, now, 0); release(SPACE); on_key(SPACE, now, 0); advance(1000)
end)

print(passed .. " passed")
