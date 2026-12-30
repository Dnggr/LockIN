# Lively effects

Approved 2026-12-30 ("Lively"). Builds on the existing `data-motion` setting: On, Reduced, Off.

## Why
LockIN works but feels plain. Movement should show where things go, and finishing something should feel good.

## Approaches
- **Calm:** movement only. **Playful:** confetti and bounce on every task; fun at first, tiring later.
- **Lively (picked):** movement everywhere, a small burst for each finished thing, confetti only for big moments.
- Built with CSS and the browser's own animation API. An animation library would not fit the start-size limit.

## What moves
- Calendar: previous/next slides, a view change zooms, events grow in when added or dropped, lift while dragged.
- Lists (tasks, notes, habits, goals): new rows slide in, the others glide to their new places.
- The strip's highlight slides to the new place; on a phone, dialogs rise. A new theme spreads from the click.
- Main buttons, theme cards and event blocks lift a little under the mouse.

## Rewards
- Task: the tick draws itself, with a small burst. The last task of today: confetti.
- Habit: burst, the streak rolls up, a flame from 7 days that grows at 30 and 100, with confetti on those days.
- Goal reached, water goal reached, a full Pomodoro: confetti. Water gets a bar, the focus timer a ring with a slow glow.
- Sounds (soft tick, chime): off until turned on in Settings, per device.

## Rules
- At most 0.3 s, never blocks input. Confetti about 1.5 s, clicks go through it, nothing is read out by a screen reader.
  The one lasting movement is the glow of a running focus timer.
- Reduced: only fades. Off: nothing moves. Sounds follow their own setting.
- Only the person's own action celebrates, never something arriving by sync.
- The confetti and sound code loads on first use, so LockIN starts as fast as before.

## Left out
Moving backgrounds, effects while typing.

## Build order
1. `ui/motion.ts` (`moves`), `ui/useGlide.ts`, `ui/celebrate.ts`, `ui/effects.ts` (lazy). 2. Lists, strip, theme, dialogs.
3. Calendar. 4. Rewards. 5. Sounds in Settings. 6. Browser tests, screenshots, 1.9.0 notes.
