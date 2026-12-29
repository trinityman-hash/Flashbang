# Flashbang

A personal replay and cinematic add-on for Minecraft Bedrock. Records your gameplay, plays it back in slow or fast motion, and films it with placed cameras or a smooth moving camera.

**Status: first version.** It passes a type check against the official scripting API and simulated tests, but has not yet been run inside Minecraft.

## Install (phone or laptop)

1. **Make a copy of your world first.** Replay temporarily changes blocks in the world.
2. Open `Flashbang.mcaddon` with Minecraft.
3. In the world's settings, activate the **Flashbang** behavior pack (the resource pack comes with it). Turn on **Cheats** if you want the `/scriptevent` command.
4. Join the world. Four items appear in your inventory.

Lost the items? Type `/scriptevent fb:items`.

## Controls

Hold an item and use it (long-press on a phone, right-click on a laptop).

| Item | What it does |
|---|---|
| Yellow: Menu | Record, open clips, speed, cameras, film, settings |
| Green: Play / Pause | Plays or pauses the replay |
| Blue: Speed | 0.1x, 0.25x, 0.5x, 1x, 2x, 4x |
| Red: Camera | Places a camera where your eyes are |

## Make a video

1. Menu > **Start recording**, play, then Menu > **Stop and save** (3 minutes at most).
2. Menu > **My clips** > your clip > **Open replay**. Double-tap jump to fly.
3. Choose a time (Menu > **Speed and time**), fly to a spot, use the Camera item. Do this at two or more times to make a moving path. Zoom is set from Menu > **Cameras** > **Place camera here**.
4. Start your screen recorder, then Menu > **Film** > **Film along moving path**. Buttons hide and playback starts after 3 seconds. Sneak or use the held item to stop. Touch buttons stay on screen so you can stop; Settings can hide them too.
5. Menu > **Close replay** puts your world back.

## What it records, and what it cannot

| Recorded | Notes |
|---|---|
| Players and mobs | Within the chosen distance, and only where the game has the world loaded. Replay shows common animals and mobs; creepers, endermen, TNT, bosses and projectiles are left out on purpose |
| Blocks broken, placed, used, exploded or moved by pistons | |
| Other block changes (water, fire, growth) | Only inside the scan box around you, and up to a few seconds late |
| Armor and held items of players | |
| Time of day | From the start of the clip |

Not recorded: particles, sounds, dropped items, weather, contents of chests, text on signs.

## Skins

The game does not let an add-on read your skin, so the add-on has 8 skin slots. In a replay: Menu > **Player skins** > pick a player > pick a slot, and turn on slim arms for Alex-style skins. The choice is remembered for that player name.

The slots start as plain coloured characters. To use real skins, save them as `skins/1.png` to `skins/8.png` next to `build.py`, then run `python3 build.py`.

## Good to know

- During a replay the real mobs still in the area stay there, so you can see doubles.
- Stay near the place you recorded while a replay is open.
- Before a replay, the changed areas are backed up, and closing the replay puts them back and returns you to where you stood. You cannot break or use blocks while a replay is open.
- A clip holds at most 8000 block changes.
- If the game closes during a replay, rejoin and stand near that place: the world is restored.
- If the phone lags, lower "Blocks checked per tick" in Settings.

## Developing

Run `python3 build.py` to create the pack files and `Flashbang.mcaddon` from this repository.

```
node --import ./tests/register.mjs --test tests/*.test.mjs
```
