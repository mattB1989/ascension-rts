# Finding and placing the right building: design

Status: built. Economy game only.

## Why
The advisor reported houses without power and suggested an Oil Power Plant. Its button was
locked behind an Oil Well, which gradual unlocks hid from the build bar (each tab shows only
the next two locked buildings), so the player had nowhere to go.

## Goals
- Advice always leads to something the player can do now.
- Any building can be found by name, even while hidden or locked.
- The land itself offers what belongs on it.

Non-goals: searching map locations; changing unlocks, costs, AI, saves or replays.
Anti-goals: menus popping up on ordinary land; right click no longer commanding units.

## Approaches
1. Advisor follows the unlock chain: fixes the cause, no help when browsing.
2. Search bar: finds anything, but the player works out the chain alone.
3. Both, sharing the chain code. **Picked** (recommended; Matt: "that is better"), and Matt
   added right click on the land.

## Design
**Unlock chain.** A read-only helper beside `UNLOCKS` in `src/sim/city/unlocks.ts` returns the
ordered steps to a locked building and the first one possible now. Where either of two
buildings will do, it takes the shorter chain. A step short of people gives "Build Houses"; one
short of technicians or a later age says so; one under construction says to wait for it.

**Advisor.** When the suggested building is locked, the card shows the chain and its button
builds the first possible step. This applies to all advice. For power it suggests a Hydro Plant
instead when the player's land has fresh water but no oil (a Wind Farm with neither). The
Next steps checklist has the same buttons.

**Search.** A box above the build tabs; `/` focuses it, Escape clears it. It matches building
names and the goods they make or use, across all tabs, roads and rail included. Results replace
the tab's items and show the tab, the cost, or the lock reason. Choosing an open one starts
placement; choosing a locked one shows its chain. Game shortcuts ignore keys typed in the box
(otherwise "r" would start a road).

**Right click (Matt's idea).** With no units selected and nothing being placed, on explored
land in the player's territory, a small menu opens at the pointer:

| Ground | Offers |
|---|---|
| Oil, stone, ore, rare-earth, uranium deposit | Oil Well, Quarry, Iron Mine, Rare-Earth Mine, Uranium Mine |
| Sea or its shore | Fishing Harbour, Trade Port, Coast Guard, River Dock |
| River or lake, or its shore | Pumping Station, Hydro Plant, Fishing Harbour, River Dock |
| Fertile farmland | Farm |
| Forest | Logging Camp |
| Anything else | nothing |

Choosing one starts normal placement at that spot, with the existing colouring of good sites; a
click confirms. Locked ones are greyed with the reason. On another owner's or unclaimed land a
deposit offers only a Regional Office if the region is unclaimed. Right click with units
selected, and right-drag to pan, stay as they are. On touch screens the same choices appear as
buttons in the ground info card.

## Builder's calls
Menu styling, result order and wording. A click confirms placement because demolishing gives
no refund.

## Checks
Unit tests for the chain, advisor, search matching and ground choices; typecheck and the full
test suite; the three flows tried in a browser. Update README and PLAN.
