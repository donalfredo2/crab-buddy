// The mod's engine side: every hook, the session's atoms, and the code that touches them. It stays one file
// on purpose. The engine reads each file to list what it does, so an atom must be declared in the file that
// reads or writes it, and $ may only be passed to functions declared in the same file or imported. Code that
// starts the crab's next segment, sets a sign or raises the flag needs those atoms and the life driver, so it
// lives here. What can be pure is kept out of it: life.ts, roam.ts, logbook.ts, signs.ts, scene.ts and the rest.
// weather.ts is the one effectful part outside: it touches no atom and hands its result back.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, PaneCloseInput, PluginOptions, Register, Timer, ToolCallInput, ToolCallResult } from 'claude-code'

import type { Activity, Antic, Beach, BreakState, Bubble, Cache, CatchKind, LifeMode, Logbook, Mood, Needs, Pose, Prop, ReactionMood, Segment, SignKind, TideLines, Tiredness, Weather, WeatherNow } from '../types'
import { reconcile, sameRods } from './fishing'
import { FRESH_MS, beachFolder, finishedElsewhere, folderName, holderOf, isBeachFile, parseBeach, pickSlot, wantsNote, whereCrabIs } from './roam'
import type { BeachRecord } from './roam'
import { DECOR, MARK_TIDE, MAX_RODS, NO_CONTEXT_SHORE, TEMPERAMENTS, hasDecor, layoutOf, planOf, rideFits, shoreFrac, tideOf, whereAt } from './life'
import type { LifeEvent } from './life'
import { line, needsLine, signLine, themeLine, themeName } from './lines'
import type { Moment } from './lines'
import { care, cooldownLeft, freshNeeds, gain, isHungry, isSleepy, petMood, rest, tick } from './pet'
import type { Care } from './pet'
import { COMMIT, EMPTY_LOG, GIT_OPTIONS, commitTitle, compactKeep, logCheck, logCommit, logFile, logNote, logText } from './logbook'
import { SCENE_H, sceneSvg, timeOfDay } from './scene'
import { SIGN_MOOD, breakKind, enqueue, heldSign, mayReplace, nextInQueue } from './signs'
import type { HeldKind } from './signs'
import { holiday, skyFor } from './sky'
import type { Sky } from './sky'
import { CLAY, COSTUMES, costumeOfDay, isCostume } from './sprites'
import { beachCells } from './terminal'
import { clip } from './text'
import { NEWS, NEWS_LONG, REPO, VERSION, newsFor } from './news'
import { KEY, MIN, cfg } from './state'
import { refreshWeather, weatherText } from './weather'
import { DEFAULT_PULSE, PULSE_IDLE_MS, isResting, nudged, pulseFrom, pulseOf, pulseText } from './pulse'
import type { Pulse } from './pulse'

const reaction = atom({ plugin: 'crab-buddy', key: 'reaction' } as const, null)
const picked = atom({ plugin: 'crab-buddy', key: 'costume' } as const, null)
const isHidden = atom({ plugin: 'crab-buddy', key: 'isHidden' } as const, false)
const stats = atom({ plugin: 'crab-buddy', key: 'stats' } as const, { startedAt: 0, turns: 0, toolCalls: 0 })
const tide = atom({ plugin: 'crab-buddy', key: 'tide' } as const, null)
const tideLines = atom({ plugin: 'crab-buddy', key: 'tideLines' } as const, null)
const contextWarned = atom({ plugin: 'crab-buddy', key: 'contextWarned' } as const, false)
const contextHinted = atom({ plugin: 'crab-buddy', key: 'contextHinted' } as const, false)
const logbook = atom({ plugin: 'crab-buddy', key: 'logbook' } as const, EMPTY_LOG)
// Each an end time, not a flag: a reload drops the timer that would have cleared it.
const plantedSign = atom({ plugin: 'crab-buddy', key: 'plantedSign' } as const, null)
const bottleUntil = atom({ plugin: 'crab-buddy', key: 'bottleUntil' } as const, 0)
const signQueue = atom({ plugin: 'crab-buddy', key: 'signQueue' } as const, [])
const rods = atom({ plugin: 'crab-buddy', key: 'rods' } as const, [])
const crabAway = atom({ plugin: 'crab-buddy', key: 'crabAway' } as const, null)
const roamNote = atom({ plugin: 'crab-buddy', key: 'roamNote' } as const, null)
const beachSlot = atom({ plugin: 'crab-buddy', key: 'beachSlot' } as const, '')
const areSignsOff = atom({ plugin: 'crab-buddy', key: 'areSignsOff' } as const, false)
const stretchedSeg = atom({ plugin: 'crab-buddy', key: 'stretchedSeg' } as const, 0)
const breaks = atom({ plugin: 'crab-buddy', key: 'breaks' } as const, { streakStart: 0, lastActive: 0, snoozedUntil: 0, toastedFor: 0 })
const areBreaksOff = atom({ plugin: 'crab-buddy', key: 'areBreaksOff' } as const, false)
const isSoundOff = atom({ plugin: 'crab-buddy', key: 'isSoundOff' } as const, false)
const needs = atom({ plugin: 'crab-buddy', key: 'needs' } as const, null)
const restedAt = atom({ plugin: 'crab-buddy', key: 'restedAt' } as const, 0)
const petName = atom({ plugin: 'crab-buddy', key: 'name' } as const, 'Crabby')
const bubble = atom({ plugin: 'crab-buddy', key: 'bubble' } as const, null)
const lastBubbleAt = atom({ plugin: 'crab-buddy', key: 'lastBubbleAt' } as const, 0)
const bubbleMode = atom({ plugin: 'crab-buddy', key: 'bubbleMode' } as const, 'rare')
const life = atom({ plugin: 'crab-buddy', key: 'life' } as const, null)
const antic = atom({ plugin: 'crab-buddy', key: 'antic' } as const, null)
const weather = atom({ plugin: 'crab-buddy', key: 'weather' } as const, null)
const turnWork = atom({ plugin: 'crab-buddy', key: 'turnWork' } as const, [])
const isTank = atom({ plugin: 'crab-buddy', key: 'isTank' } as const, false)
const needsYou = atom({ plugin: 'crab-buddy', key: 'needsYou' } as const, null)
const areNeedsOff = atom({ plugin: 'crab-buddy', key: 'areNeedsOff' } as const, false)
const areTipsOff = atom({ plugin: 'crab-buddy', key: 'areTipsOff' } as const, false)
const usage = atom({ plugin: 'crab-buddy', key: 'usage' } as const, null)
/** The limit windows last seen, so one reading without them does not take the hourglass away. */
const limitsKept = atom({ plugin: 'crab-buddy', key: 'limitsKept' } as const, null)
const isHourglassOff = atom({ plugin: 'crab-buddy', key: 'isHourglassOff' } as const, false)
const spend = atom({ plugin: 'crab-buddy', key: 'spend' } as const, EMPTY_SPEND)
const isSpendOff = atom({ plugin: 'crab-buddy', key: 'isSpendOff' } as const, false)
const cache = atom({ plugin: 'crab-buddy', key: 'cache' } as const, null)
const isCacheOff = atom({ plugin: 'crab-buddy', key: 'isCacheOff' } as const, false)
const circles = atom({ plugin: 'crab-buddy', key: 'circles' } as const, NO_CIRCLES)

// savvy-progress draws its own crab in its bar: ours steps aside while that bar is up. Written here, where it's
// read: the engine lists what a module reads from $.state, so the reference must be a literal in this file.
const savvyFlow = { plugin: 'savvy-progress', key: 'flow' } as const
import { nextUsage, noHourglass, usageMark, usageSign, usageStat } from './usage'
import { EMPTY_SPEND, addTurn, measureSpend, nextMilestone, spendDetail, spendSign, spendStat } from './spend'
import { keepLimits, mergeReading } from './reading'
import type { Figures, Limit, Reading, Source } from './reading'
import { ASHES_MS, TTL_1H, cacheDetail, cacheStat, coldAt, fireOf, inWords, keepFire, nextChangeAt, relit, retimed, rewriteText, shouldNudge, shouldTipCold, ttlOf } from './cache'
import { ALERTS, WAIT_ALERT_MS, addWait, alertOf, alertText, flagWords, waitStat, waitedWords } from './wait'
import type { AlertMode } from './wait'
import { NO_CIRCLES, afterCheck, afterFail, circlesToast, newTurn } from './circles'
import { seaText } from './sea'
import { ashorePrompt, ashoreText, hasLog, keepLog, keptLogs, markShown, washedUp } from './ashore'
import { legend } from './legend'
import { SWITCHES, isModeName, modeOf, modeText, offList, settingsFor } from './modes'
import type { Bubbles, Settings, SwitchName } from './modes'
import type { Costume, CrabLook } from './sprites'


const REACT_MS = 2600
const WAVE_MS = 4000
const CARE_MS = 3200
const BUBBLE_MS = 4500
const GREET_MS = 8000
const IDLE_MS = 15 * MIN
const AWAKE_MS = 10 * MIN
const SNOOZE_MS = 30 * MIN
const TIDE_SWEATY = 0.85
const TIDE_WARN = 0.9
/** Under this the warnings are ready to show again. */
const TIDE_REARM = 0.4
/** How long a compaction takes to land, and how often to look. */
const EBB_MS = 200
const EBB_TRIES = 5
/** With no size in the plain usage, the local count is made at most this often, outside turn ends. */
const COUNT_EVERY_MS = 20_000
const sizeOf = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null)
/** When the turn and measurement hooks last came, for /crab debug. */
const seen = { turnStart: 0, turnComplete: 0, measure: 0 }
/** What a source carried: whether it had a size (and which), the kinds of limit windows, how many windows it sent that could not be read, whether a cost, and for the poll whether the last summary had a breakdown. */
type Carried = { tokens: boolean; size: number | null; limits: string[]; unread: number; cost: boolean; breakdown?: boolean }
/** What each source last said about the context, for /crab debug. */
const probe = {
  event: null as number | null, usage: null as number | null, counted: null as number | null, countedAt: -Infinity, window: 0, used: 'none',
  /** The last measurement event, and the last plain poll ('failed': it threw). */
  sent: null as Carried | null, polled: null as Carried | null | 'failed',
  /** Where the last reading's limit windows came from. */
  limitsFrom: 'none' as Source,
  /** Where and when limit windows last actually arrived; null before any did, and once they have left. */
  limitsCame: null as { from: 'event' | 'poll'; at: number } | null,
}
/** The figures of one source, with how many of the limit windows it sent were not ones and were dropped. */
type Received = Figures & { unread?: number }
/** The limit kinds and cost a source carried, read through a cast: older engines' types may lack them. */
function carriedOf(size: number | null, source: Received | undefined): Carried {
  return { tokens: size !== null, size, limits: (source?.rateLimits ?? []).map(l => String(l.kind)), unread: source?.unread ?? 0, cost: !!source?.cost }
}
const isLimit = (l: unknown): l is Limit => !!l && typeof l === 'object' && typeof (l as Limit).kind === 'string' && Number.isFinite((l as Limit).percentUsed)
/**
 * The figures an event or a poll carries, read through a cast: older engines' types may lack the limits and
 * the cost, and nothing is typed at run time. A limit window that is not one (no kind, no percent) is dropped,
 * and counted, so /crab debug can say a surface sent windows in a shape this does not read.
 */
function figuresOf(source: unknown): Received {
  const f = (source ?? {}) as { context?: Figures['context']; rateLimits?: unknown; cost?: Figures['cost']; changed?: unknown }
  const sentLimits: unknown[] | undefined = Array.isArray(f.rateLimits) ? f.rateLimits : undefined
  const rateLimits = sentLimits?.filter(isLimit)
  return {
    context: f.context,
    rateLimits,
    unread: sentLimits && rateLimits ? sentLimits.length - rateLimits.length : 0,
    cost: f.cost,
    changed: Array.isArray(f.changed) ? f.changed : undefined,
  }
}
/** Whether the latest summary call returned a breakdown, kept on the last poll's record too. */
function noteBreakdown(has: boolean): void {
  if (probe.polled && probe.polled !== 'failed') probe.polled.breakdown = has
}
/** The engine compacts a conversation this big left idle for about 54 minutes. */
const IDLE_MARK = 200_000
/** The engine won't let its minimum go lower than this. */
const IDLE_FLOOR = 100_000
const SIGN_MS = 2 * MIN
const CONTEXT_SIGN_MS = 10 * MIN
const HELD_SIGN_MS = 7000
/** The same news again this soon (a subagent's burst of commits) is not news. */
const SIGN_GAP_MS = 20_000
/** A burst of spawns is one look at the list. */
const LINES_MS = 500
/** How often it checks its lines while any are out. */
const WATCH_MS = 5000
/** A second cast this soon stays a rod in the sand: it's already at the water. */
const CAST_GAP_MS = 30_000
/** How often a roaming session writes its file and reads the others'. */
const ROAM_MS = 3000
/** /clear empties the session's state just after it ends: this is when to fill it again. */
const CLEAR_MS = 1000
const BOTTLE_MS = 5 * MIN
const CHIRP = 'sounds/chirp.wav'
/** The campfire in words, for the picture's description. */
const FIRE_WORD = { blaze: 'by a blazing campfire', fire: 'by a campfire burning down', embers: 'by glowing embers', ashes: 'by a cold campfire' } as const
const BUBBLE_GAP: Record<string, number> = { often: 5 * MIN, rare: 15 * MIN }
const NOTICE_MS = 1600
const PROP_MS = 3500
/** A different tool's prop waits this long, so a burst of calls doesn't flicker. */
const PROP_SWITCH_MS = 3000
/** VS Code closes a picture's frame after 30 s with nothing moving, and the next one starts healthy. */
const RESTART_MS = 35_000
// Long enough for any dialog left open: a reload or a missed answer takes the flag down after this.
const NEEDS_MAX_MS = 10 * MIN

// The tool Claude is using, mirrored by a prop in the crab's claw.
const PROPS: Record<string, Prop> = {
  Read: 'scroll', Grep: 'magnifier', Glob: 'magnifier', Edit: 'hammer', Write: 'hammer', NotebookEdit: 'hammer',
  Bash: 'keyboard', WebSearch: 'binoculars', WebFetch: 'binoculars', Agent: 'rod', Task: 'rod',
}
const EDITS = new Set(['Edit', 'Write', 'NotebookEdit'])
// Tools whose whole point is a person's answer.
const ASKS_YOU: ReadonlySet<string> = new Set(['AskUserQuestion', 'ExitPlanMode'])


const TERMINAL_GLYPH: Record<Mood, string> = {
  nap: 'z', work: '…', wander: '·', cheer: '✦', daze: '✗', wave: '👋', party: '🎉', cool: '😎', nervous: '💦', stretch: '🙆', eat: '🍤', play: '🎾', love: '♥',
}
const MOOD_WORD: Record<Mood, string> = {
  nap: 'napping', work: 'working', wander: 'wandering', cheer: 'cheering', daze: 'dazed', wave: 'waving', party: 'partying',
  cool: 'cool', nervous: 'nervous', stretch: 'stretching', eat: 'eating', play: 'playing', love: 'happy to be petted',
}
const ACT_WORD: Partial<Record<Activity, string>> = {
  lookAround: 'looking around', gaze: 'looking at you', peek: 'peeking at the buttons', muse: 'thinking', dig: 'digging',
  forage: 'looking for shells', kick: 'kicking a pebble', inspect: 'checking its shell', hide: 'hiding in a shell',
  sway: 'swaying with the seaweed', sunbathe: 'sunbathing', butterfly: 'chasing a butterfly', seagull: 'ducking from a seagull',
  ride: 'out on its gadget', fish: 'watching a fish', neighbour: 'saying hi to a neighbour', yawn: 'yawning', sneeze: 'sneezing', hiccup: 'hiccuping',
  skywatch: 'watching the sky', dance: 'dancing', build: 'building its sandcastle', tidy: 'tidying up the work pile', friend: 'playing with its friend',
  cast: 'casting a line', reel: 'reeling a line in',
}

// git's own options may sit before the subcommand, read as the commit's are (logbook.ts).
const PUSH = new RegExp(String.raw`\bgit${GIT_OPTIONS}\s+push\b`)
const MERGED = /\b(?:gh\s+pr|glab\s+mr)\s+merge\b/
const PR_OPEN = /\bgh\s+pr\s+create\b/
const MR_OPEN = /\bglab\s+mr\s+create\b/
// The same moves through a connected tool, whichever host it talks to.
const PR_TOOL = /^mcp__.*create_pull_?request/i
const MR_TOOL = /^mcp__.*create_merge_?request/i
const MERGE_TOOL = /^mcp__.*merge_(?:pull|merge)_?request/i
// `claude"?` also catches a quoted path to the binary: `"/…/claude" plugin test`.
const TEST = /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test|pytest|vitest|jest|go\s+test|cargo\s+test|claude"?\s+plugin\s+test|xcodebuild\s+test)\b/
const BUILD = /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build|xcodebuild|cargo\s+build|go\s+build|tsc)\b/

// What a finished shell command makes the crab feel; null when it is none of ours.
export const reactionTo = (command: string, isError: boolean): ReactionMood | null => {
  if (COMMIT.test(command)) return isError ? null : 'party'
  if (TEST.test(command)) return isError ? 'nervous' : 'cool'
  if (BUILD.test(command)) return isError ? null : 'cool'
  return null
}

/** The news in a finished shell command: the furthest step wins, so `commit && push` is one sign. */
export const newsOf = (command: string, isError: boolean): HeldKind | null => {
  if (isError) return null
  if (MERGED.test(command)) return 'merged'
  if (PR_OPEN.test(command)) return 'pr'
  if (MR_OPEN.test(command)) return 'mr'
  if (PUSH.test(command)) return 'pushed'
  return COMMIT.test(command) ? 'commit' : null
}

export const toolNewsOf = (tool: string): HeldKind | null =>
  MERGE_TOOL.test(tool) ? 'merged' : PR_TOOL.test(tool) ? 'pr' : MR_TOOL.test(tool) ? 'mr' : null

/** What a finished shell command adds to the log. A failed commit is no commit. */
export const logShell = (log: Logbook, command: string, isError: boolean): Logbook => {
  let next = log
  if (TEST.test(command)) next = logCheck(next, 'test', !isError)
  if (BUILD.test(command)) next = logCheck(next, 'build', !isError)
  return COMMIT.test(command) && !isError ? logCommit(next, commitTitle(command)) : next
}

export const tirednessOf = (level: number | null): Tiredness =>
  level === null ? 'fresh' : level >= TIDE_SWEATY ? 'sweaty' : level >= MARK_TIDE ? 'tired' : 'fresh'

export const fmtTokens = (tokens: number): string => `${Math.round(tokens / 1000)}k`

export const fmtDuration = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return `${h}h ${m}m`
  return m ? `${m}m ${s % 60}s` : `${s}s`
}

// Due once the streak reaches the limit, unless snoozed or idle long enough to reset.
export const isBreakDue = (b: BreakState, now: number, limitMs: number): boolean =>
  limitMs > 0 && b.streakStart > 0 && now - b.lastActive < IDLE_MS && now - b.streakStart >= limitMs && now >= b.snoozedUntil

export const cleanName = (raw: string): string =>
  clip(raw, 16)

const isNeeds = (v: unknown): v is Needs =>
  !!v && typeof v === 'object' && ['food', 'fun', 'energy', 'updatedAt'].every(k => typeof (v as Record<string, unknown>)[k] === 'number')

const numberOption = (options: PluginOptions, name: string, fallback: number): number => {
  const v = Number(options[name])
  return Number.isFinite(v) && v >= 0 ? v : fallback
}

const hourOf = (now: number): number => new Date(now).getHours()
/** Where the sea starts now for this tide, with the small tide of the hour on top. */
const shoreAt = (level: number | null, now: number): number => shoreFrac(level, new Date(now).getHours() + new Date(now).getMinutes() / 60)

/** Shells it takes to earn the crown. */
export const KING_SHELLS = 50

// Module scope is fine: a reload mid-turn only delays the idle check by a turn.
let isTurnRunning = false
/** This turn's last word was a commit or green tests, with no edit since. */
let isCleanStop = false
// The strip's last drawn width: a new segment plans its walks for it.
let lastWidth = 800
// What the surface last reported for the strip, for /crab size.
let lastBand: { surface: string; columns: number; viewport?: number; width: number } | null = null
// Where the surface last seated the tank, for /crab tank to report.
let tankSeat: { placement: string; columns: number } | null = null
const TANK = 'crab-tank'
// The terminal's beach: each drawn Raster by its site, repainted on a timer.
const RASTER = 'crab-beach'
const rasters = new Map<string, { columns: number; rows: number }>()
let frame = 0
let isPainting = false
let painter: Timer | null = null
// VS Code's heartbeat (pulse.ts): the picture drawn again on a timer, so it doesn't hang on the image's clock.
let pulseCfg: Pulse = DEFAULT_PULSE
let pulse: Timer | null = null
let isBeating = false
/** Beats since it started: napping, only every fps-th asks for a picture. */
let pulseTick = 0
/** Pictures asked for: the nudge alternates on it, so every one differs from the last. */
let beat = 0
/** When VS Code last drew the beach, wall clock: none for a while and the heartbeat stops. */
let pictureAt = -Infinity
/**
 * When the session last stirred: a turn, a reply, a tool call, a prompt, a command, a care button. A picture the heartbeat asked for
 * is no sign of life (it would keep itself going for ever), so this is what lets it rest.
 */
let stirredAt = -Infinity
let ticker: Timer | null = null
// Only while a line is out.
let watcher: Timer | null = null
let isLookDue = false
let lastCast = -CAST_GAP_MS
// Roaming. In the module because /clear empties the atoms and keeps these; the slot is
// copied to an atom because a reload does the opposite.
const beachOf = { slot: '', token: '', repo: '', personAt: 0, doneAt: 0, isNeeds: false }
const others = new Map<string, { mtimeMs: number; beach: BeachRecord }>()
/** Slots this session could not write: never picked again, so one bad file can't hold roaming up. */
const badSlots = new Set<string>()
let rover: Timer | null = null
let isRoamBusy = false

export const dayKey = (now: number): string => {
  const d = new Date(now)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}
type Castle = { day: string; stage: number; last: string }
type Shells = { count: number; last: string }
const isCastle = (v: unknown): v is Castle => !!v && typeof v === 'object' && typeof (v as Castle).day === 'string' && typeof (v as Castle).stage === 'number'
const isShells = (v: unknown): v is Shells => !!v && typeof v === 'object' && typeof (v as Shells).count === 'number'
const segKey = (seg: Segment): string => `${seg.startAt}:${seg.seed}`

/** One more castle stage, today's; null when this segment already built (a second session, a replay). */
export const nextCastle = (stored: unknown, today: string, key: string): Castle | null => {
  if (isCastle(stored) && stored.last === key) return null
  const stage = isCastle(stored) && stored.day === today ? stored.stage : 0
  return { day: today, stage: Math.min(5, stage + 1), last: key }
}

export const nextShells = (stored: unknown, key: string): Shells | null => {
  if (isShells(stored) && stored.last === key) return null
  return { count: (isShells(stored) ? stored.count : 0) + 1, last: key }
}

/** Today's costume where you are: a holiday's own, else the day's. */
export const costumeAt = (now: number): Costume => {
  const d = new Date(now)
  const hol = holiday(d)
  return hol === 'halloween' ? 'ghost' : hol === 'christmas' ? 'santa' : hol === 'oktoberfest' ? 'oktoberfest' : costumeOfDay(now, d.getTimezoneOffset())
}

/** What it wears unless you picked: a holiday's costume stays on in the rain, a daily one gives way to the raincoat. */
export const wornAt = (now: number, weatherKind?: Weather): Costume => {
  const day = costumeAt(now)
  return (weatherKind === 'rain' || weatherKind === 'storm') && (COSTUMES as readonly string[]).includes(day) ? 'raincoat' : day
}

export const themeAt = (now: number): string => themeName(costumeAt(now), holiday(new Date(now)))

// The strip's own width, in px, on the surfaces that draw it as an image. The image always
// takes the row's room left of the buttons; this only sets how wide a beach is drawn into
// it, so a wrong guess stretches the pixels a little and never leaves a gap.
// Desktop: a cell of the code font is about 8 px. With a 125 px reserve the row had 60 to
// 120 px spare beside the three buttons, so 75 leaves them room either way; Snooze takes
// about 50 more. VS Code: a column is the chat font's wide `─`, about 13.5 px, and its
// native buttons are larger.
const ROOM = { desktop: { cell: 8, buttons: 75, snooze: 50 }, vscode: { cell: 13.5, buttons: 120, snooze: 70 } }

export const stripWidth = (bodyColumns: number, isDue: boolean, surface?: string): number => {
  const room = surface === 'vscode' ? ROOM.vscode : ROOM.desktop
  return Math.max(200, Math.min(1600, Math.round((bodyColumns || 100) * room.cell) - room.buttons - (isDue ? room.snooze : 0)))
}

/**
 * Where a surface seats a pane. `widget` is the desktop's small form of a minimized pane: drawn as the low band.
 * `full` (newer Claude Code) gives the pane the whole view: drawn like the dock, tall and with more sky.
 */
export type Seat = 'dock' | 'full' | 'inline' | 'widget'

/** A seat with room to grow tall: the dock beside the chat, or the whole view. */
const isTall = (placement: Seat): boolean => placement === 'dock' || placement === 'full'

/**
 * The tank: the same beach drawn bigger (2x in a 352 px dock by default; 1x to 2.5x
 * by width), with more sky above. Docked beside the chat it is nearly square; seated
 * above the prompt, a low band. 8 px a cell, less a cell of margin.
 */
export const tankSize = (bodyColumns: number, placement: Seat) => {
  const width = Math.max(200, Math.min(1600, (bodyColumns || 40) * 8 - 8))
  const scale = Math.max(1, Math.min(2.5, width / 176))
  const height = isTall(placement) ? Math.max(160, Math.min(640, Math.round(width * 0.8))) : 160
  return { width, height, sceneWidth: Math.round(width / scale), sceneHeight: Math.max(SCENE_H, Math.round(height / scale)) }
}

/** The terminal's strip is four rows: eight pixels tall, room for the crab drawn from the desktop's own art. */
export const STRIP_ROWS = 4

/** The terminal's strip, leaving room for the buttons beside it. */
export const terminalColumns = (bodyColumns: number, isDue: boolean): number => Math.max(20, (bodyColumns || 100) - (isDue ? 30 : 18))

/** The tank in a terminal: docked or full, as tall as the pane allows up to 14 rows; inline, 4. */
export const terminalTankRows = (bodyRows: number, placement: Seat): number =>
  isTall(placement) ? Math.max(4, Math.min(14, bodyRows - 2)) : 4

async function todays($: EngineInterface): Promise<Costume> {
  return wornAt(await $.clock.now(), (await read($, weather))?.kind)
}

/** What it has on: the one you picked, else today's. */
async function wearing($: EngineInterface): Promise<Costume> {
  const choice = await read($, picked)
  return isCostume(choice) ? choice : todays($)
}

async function react($: EngineInterface, mood: ReactionMood, ms = REACT_MS, first?: Activity, sign?: string): Promise<void> {
  const now = await $.clock.now()
  // Your own care and bad news go first; anything else lets a sign finish.
  if (!sign && !OVER_A_SIGN.has(mood) && (heldSign(await read($, life), now) || (await read($, needsYou)))) return
  const until = now + ms
  await update($, reaction, () => ({ mood, until }))
  $.clock.after(ms, () => {
    void update($, reaction, r => (r && r.until <= until ? null : r))
  })
  await startSegment($, { hold: { pose: mood, ms, ...(sign ? { sign } : {}) }, ...(first ? { first } : {}) })
}

const OVER_A_SIGN: ReadonlySet<ReactionMood> = new Set(['eat', 'play', 'love', 'nervous'])
// When each kind last went up. A reload forgets it, which at worst repeats one sign.
const lastSign = new Map<SignKind, number>()

/** Puts news on a sign, or in line for one. False when signs are off: the caller does what it did before. */
async function holdUp($: EngineInterface, kind: HeldKind, opts: { time?: string; first?: Activity; isAlways?: boolean } = {}): Promise<boolean> {
  if (await read($, areSignsOff)) return false
  const now = await $.clock.now()
  if (!opts.isAlways && now - (lastSign.get(kind) ?? -SIGN_GAP_MS) < SIGN_GAP_MS) return true
  lastSign.set(kind, now)
  const text = signLine(kind, now / 1000, opts.time)
  if (heldSign(await read($, life), now) || (await read($, needsYou))) await update($, signQueue, q => enqueue(q, { kind, text, at: now }))
  else await raiseSign($, kind, text, opts.first)
  return true
}

/** After an update, what's new goes up on a sign once, for every window together; a first install is pointed to /crab what. */
async function announceNews($: EngineInterface, hasMet: boolean): Promise<void> {
  const what = newsFor(await $.store.get(KEY.seenVersion), hasMet)
  if (what === 'same') return
  await $.store.set(KEY.seenVersion, VERSION)
  if (what === 'updated') await holdUp($, 'news', { time: NEWS, isAlways: true })
  // A first install: the crab says once where the beach is explained. A bubble, not a toast: it is the crab's hello.
  else if ((await read($, bubbleMode)) !== 'off') await showBubble($, FIRST_HELLO, await $.clock.now(), GREET_MS)
}

/** What it says the first time it is ever seen: where to find out what the beach means. */
export const FIRST_HELLO = 'new here? try /crab what'

// A bubble is drawn where a sign would be held. The hello is small talk: news or the red flag takes its place.
async function dropHello($: EngineInterface): Promise<void> {
  if ((await read($, bubble))?.text === FIRST_HELLO) await update($, bubble, () => null)
}

/** The hint beside /crab in the prompt box: the commands most people want, help first, so it fits on one line. */
export const ARGUMENT_HINT = '[help | what | feed | play | pet | tank | weather | cost | stats | mode | <costume> | …]'

/**
 * What /crab help says: every command, grouped. The hint in the prompt box only has room for a few, so this
 * is where the rest are found.
 */
const HELP = [
  `crab-buddy ${VERSION}. ${NEWS_LONG}`,
  '',
  'Look after it',
  '  /crab feed, play or pet    care for it',
  '  /crab ride                 send it off on its gadget',
  '  /crab name <name>          give it a name',
  '  /crab snooze               snooze the break reminder for 30 minutes',
  '',
  'Find out',
  '  /crab what                 what everything on the beach means, right now',
  '  /crab stats                the session, its needs, shells and fish, and how long Claude waited for you',
  '  /crab sea                  what fills the context',
  '  /crab last                 what was left open here last time',
  '  /crab cost                 what this session has cost, in dollars and tokens',
  '  /crab cache                how long the prompt cache likely stays warm (the campfire)',
  '  /crab weather              the real weather, and where it is for',
  '  /crab lines                the subagents out fishing',
  '  /crab log                  what it noted about your work, for the summary',
  '  /crab theme                today\'s theme',
  '  /crab size                 what this surface reports for the strip',
  '  /crab debug                what the sea and the campfire are going by, to paste in a report',
  '',
  'Where it lives',
  '  /crab tank, /crab strip    a pane of its own, or back above the prompt',
  '  /crab roam on|off          one crab across all your windows, or one each',
  '  /crab where, /crab here    where it is, and calling it over',
  '  /crab off, /crab on        hide or show it',
  '  /crab restart              hide it 35 seconds so it is drawn afresh',
  '  /crab pulse                VS Code: how the beach keeps moving (redraw, nudge, off, 1-10 a second)',
  '',
  'Dress it up',
  `  /crab <costume>            ${COSTUMES.join(', ')}`,
  '  /crab today                today\'s costume; a bare /crab picks one',
  '',
  'Switch parts on or off',
  '  /crab mode full|helper|quiet   all of them at once: everything, no bubbles, or only what is silent',
  '  /crab signs, needs, tips, hourglass, cost, cache, circles, log, breaks or sound  on|off',
  '  /crab bubbles often|rare|off',
  '  /crab alert off|chirp|notify|both   a sound or a notification once Claude has waited a minute',
  '',
  `More: ${REPO}#buttons-and-commands`,
  'Tell the author what you think: /crab feedback',
].join('\n')

/** What /crab feedback says: where to write, and the facts worth pasting. Nothing is sent from here. */
async function feedbackText($: EngineInterface): Promise<string> {
  const now = await settingsNow($)
  const off = [...offList(now), ...((await readStore($, KEY.hidden, false)) ? ['the crab itself'] : [])]
  const facts = `crab-buddy ${VERSION}, mode ${modeOf(now)}, alert ${now.alert}, roaming ${(await readStore($, KEY.roam, false)) ? 'on' : 'off'}, VS Code pulse ${pulseCfg.mode === 'off' ? 'off' : `${pulseCfg.mode} ${pulseCfg.fps}`}, switched off: ${off.length ? off.join(', ') : 'nothing'}`
  return [
    'Thanks! Tell the author here, nothing is sent from this command:',
    `${REPO}/issues/new/choose`,
    '',
    'Turned something off? That helps most: say what, and why.',
    'Something not showing, like the sea or the campfire? Paste /crab debug too.',
    `Paste this along: ${facts}`,
  ].join('\n')
}

const clockAt = (at: number, now: number): string => (at > 0 ? `${fmtDuration(now - at)} ago` : 'never')
const tokensOr = (n: number | null): string => (n === null ? 'none' : fmtTokens(n))

const carriedWords = (c: Carried): string =>
  [
    c.size !== null ? `size ${fmtTokens(c.size)}` : 'no size',
    `${c.limits.length ? `limits ${c.limits.join(', ')}` : 'no limits'}${c.unread ? ` (${c.unread} not understood)` : ''}`,
    c.cost ? 'cost' : 'no cost',
  ].join(', ')

/** Where the last reading's limit windows came from, and for kept ones where and when they last arrived. */
function limitsFromWords(now: number): string {
  const came = probe.limitsCame
  if (probe.limitsFrom !== 'kept' || !came) return probe.limitsFrom
  return `kept (last came with ${came.from === 'event' ? 'a measurement' : 'a poll'}, ${clockAt(came.at, now)})`
}

/** Why there is no hourglass, or null when one stands; the same words for /crab what and /crab debug. */
async function hourglassWhy($: EngineInterface): Promise<string | null> {
  const used = await read($, usage)
  return noHourglass({
    isOff: await read($, isHourglassOff),
    hasLimits: used?.kind === 'limit',
    budgetUsd: cfg.budgetUsd,
    hasCost: (await read($, spend)).usd !== null,
  })
}

/** The hourglass block's first line for /crab debug: the reading in words, or why there is none. */
async function hourglassWords($: EngineInterface, now: number): Promise<string> {
  const why = await hourglassWhy($)
  const used = await read($, usage)
  return why === null && used ? usageStat(used, now) : (why ?? 'no usage limit reported yet')
}

/**
 * What /crab debug says: where the sea and the campfire get what they show, source by source, so a report
 * from a surface the author can't run says which one is missing. Read only, and nothing is sent.
 */
async function debugText($: EngineInterface): Promise<string> {
  const now = await $.clock.now()
  const plain = await $.session.usage().catch(() => null)
  // The answer is untyped at run time: a window only when the poll itself has one.
  const pollWindow = sizeOf(plain?.context?.window) || 0
  const counted = await localCount($)
  const water = await read($, tide)
  const lines = await read($, tideLines)
  const seg = await read($, life)
  const c = await read($, cache)
  const fire = fireOf(c, now)
  const shells = (await traces($)).shells
  const unlocked = (Object.keys(DECOR) as (keyof typeof DECOR)[]).filter(k => hasDecor(k, shells, lastWidth))
  return [
    `crab-buddy ${VERSION} on ${lastBand?.surface ?? 'no strip drawn yet'}, strip ${lastWidth} px, VS Code pulse ${pulseCfg.mode} ${pulseCfg.fps}`,
    '',
    'The sea (the context):',
    `  last measurement: ${tokensOr(probe.event)}, plain usage: ${plain ? `${tokensOr(sizeOf(plain?.context?.tokens))}${pollWindow ? ` of a ${fmtTokens(pollWindow)} window` : ', window not in the poll'}` : 'unavailable'}, local count: ${tokensOr(counted)}`,
    `  measurement carried: ${probe.sent ? carriedWords(probe.sent) : 'nothing yet'}`,
    `  poll answered: ${probe.polled === 'failed' ? 'failed' : probe.polled ? `${carriedWords(probe.polled)}, ${probe.polled.breakdown ? 'a breakdown' : 'no breakdown'}` : 'nothing yet'}`,
    `  going by: ${probe.used}${water ? `, ${fmtTokens(water.tokens)}${water.isCounted ? ' (counted)' : ''}` : ', nothing yet'}`,
    `  compacts at: ${lines ? fmtTokens(lines.full) : 'not read yet'}, mark: ${water?.mark ? fmtTokens(water.mark) : 'none'}${probe.limitsFrom === 'none' ? ' (no plan limits seen)' : ''}`,
    `  level: ${water ? water.level.toFixed(2) : 'none'}, shoreline at ${Math.round(100 * shoreAt(water?.level ?? null, now))}% now, ${Math.round(100 * (seg?.shore ?? NO_CONTEXT_SHORE))}% as drawn`,
    '',
    'The hourglass (the usage limit):',
    `  ${await hourglassWords($, now)}`,
    `  limits known from: ${limitsFromWords(now)}`,
    '',
    'The campfire (the prompt cache):',
    `  ${c ? `${fire ?? 'gone'}, fed ${clockAt(c.at, now)}, ${Math.round(c.ttlMs / 60_000)} min cache (${c.why})` : 'not lit yet'}${(await read($, isCacheOff)) ? ', switched off' : ''}`,
    `  turn start: ${clockAt(seen.turnStart, now)}, turn end: ${clockAt(seen.turnComplete, now)}, measurement: ${clockAt(seen.measure, now)}`,
    `  shells: ${shells}, unlocked: ${unlocked.length ? unlocked.join(', ') : 'nothing'}`,
    '',
    'Nothing is sent from this command.',
  ].join('\n')
}

async function raiseSign($: EngineInterface, kind: HeldKind, text: string, first?: Activity): Promise<void> {
  await dropHello($)
  await react($, SIGN_MOOD[kind], HELD_SIGN_MS, first, text)
  $.clock.after(HELD_SIGN_MS, () => void nextSign($))
}

async function nextSign($: EngineInterface): Promise<void> {
  // The flag stays up alone: the news waits, and goes up once it comes down.
  if (await read($, needsYou)) return
  const { next, rest } = nextInQueue(await read($, signQueue), await $.clock.now())
  await update($, signQueue, () => rest)
  if (next) await raiseSign($, next.kind as HeldKind, next.text)
}

/**
 * Plants a sign in the sand. One stands at a time: a sign that matters more than the new one keeps its place
 * (signs.ts), and the answer says whether the new one went up.
 */
async function plantSign($: EngineInterface, kind: SignKind, ms: number, time?: string): Promise<boolean> {
  const now = await $.clock.now()
  const standing = await read($, plantedSign)
  if (standing && standing.until > now && !mayReplace(kind, standing.kind)) return false
  const until = now + ms
  await update($, plantedSign, () => ({ text: signLine(kind, now / 1000, time), until, kind }))
  $.clock.after(ms, () => {
    void update($, plantedSign, p => (p && p.until <= until ? null : p))
  })
  return true
}

// Tool calls under way, newest last: a permission request names its tool and its agent, not its call.
const waiting = new Map<string, { tool: string; agentId: string | null }>()

/**
 * Claude is waiting for you: it turns to you and holds up a red flag until the answer comes.
 * Silent unless asked: Claude Code raises its own notifications, so a sound or one of the crab's own after a
 * minute is for /crab alert to switch on.
 */
async function raiseFlag($: EngineInterface, id: string, what: string): Promise<void> {
  if (await read($, areNeedsOff)) return
  if ((await read($, needsYou))?.id === id) return
  const now = await $.clock.now()
  await dropHello($)
  await update($, needsYou, () => ({ what, id, since: now }))
  await claimCrab($, 'needs')
  await startSegment($, { hold: { pose: 'look', ms: NEEDS_MAX_MS } })
  $.clock.after(NEEDS_MAX_MS, () => void lowerFlag($, id, now))
  $.clock.after(WAIT_ALERT_MS, () => void alertWaiting($, id, now).catch(() => undefined))
}

/** A minute on and the same flag still up: the chirp, a notification or both, where /crab alert asked for one. */
async function alertWaiting($: EngineInterface, id: string, since: number): Promise<void> {
  const flag = await read($, needsYou)
  if (!flag || flag.id !== id || flag.since !== since) return
  const mode = alertOf(await $.store.get(KEY.alert))
  if (mode === 'chirp' || mode === 'both') void $.audio.play({ asset: CHIRP }, { gain: 0.5 }).catch(() => undefined)
  if (mode === 'notify' || mode === 'both') await $.ui.notify(`Claude has waited a minute: ${flag.what}.`, { title: `${await read($, petName)} the crab`, key: 'crab-waiting' }).catch(() => undefined)
}

/** The answer came, or you're back: the flag comes down and news that waited goes up. */
async function lowerFlag($: EngineInterface, id?: string, since?: number): Promise<void> {
  const cur = await read($, needsYou)
  if (!cur || (id !== undefined && cur.id !== id) || (since !== undefined && cur.since !== since)) return
  await update($, needsYou, () => null)
  const seg = await read($, life)
  const now = await $.clock.now()
  // The wait goes on the day's count, for every window together. Its own bookkeeping: a failure here costs nothing else.
  await $.store.get(KEY.waited)
    .then(kept => $.store.set(KEY.waited, addWait(kept, dayKey(now), now - cur.since, NEEDS_MAX_MS, now)))
    .catch(() => undefined)
  // Still facing you for the flag: it gets on with its life.
  if (seg?.hold?.pose === 'look' && seg.startAt >= cur.since && now < seg.startAt + seg.hold.ms) await startSegment($)
  await nextSign($)
}

// What it should be doing now: the break reminder, working with Claude, its own life, or asleep.
async function desiredMode($: EngineInterface): Promise<LifeMode> {
  if (await read($, crabAway)) return 'away'
  const now = await $.clock.now()
  const b = await read($, breaks)
  if (!(await read($, areBreaksOff)) && isBreakDue(b, now, cfg.breakMs)) return 'stretch'
  if (isTurnRunning) return 'work'
  const n = (await read($, needs)) ?? freshNeeds(now)
  const isAwake = b.lastActive > 0 && now - b.lastActive < AWAKE_MS && timeOfDay(hourOf(now)) !== 'night' && !isSleepy(n)
  return isAwake ? 'idle' : 'sleep'
}

async function traces($: EngineInterface): Promise<{ castle: number; shells: number; golden: number; layout?: number; earned?: number }> {
  const now = await $.clock.now()
  const c = await $.store.get(KEY.castle)
  const sh = await $.store.get(KEY.shells)
  const gold = await $.store.get(KEY.golden)
  // When you met is this install's own: it stays put, on this machine, and every window reads the same one.
  const met = await $.store.get(KEY.firstMet)
  const earned = await $.store.get(KEY.earned)
  return {
    castle: isCastle(c) && c.day === dayKey(now) ? c.stage : 0, shells: isShells(sh) ? sh.count : 0, golden: isShells(gold) ? gold.count : 0,
    ...(typeof met === 'number' ? { layout: met >>> 0 } : {}),
    ...(typeof earned === 'number' ? { earned } : {}),
  }
}

/**
 * Starts the next stretch of its life from wherever it stands now, so it never
 * jumps. A "!" from noticing you, or a sign it's holding up, carries over into the new segment.
 */
async function startSegment($: EngineInterface, opts: { hold?: { pose: Pose; ms: number; sign?: string }; first?: Activity; haul?: CatchKind; isLeaving?: boolean } = {}): Promise<void> {
  const now = await $.clock.now()
  const cur = await read($, life)
  let p = 0
  let face: 1 | -1 = 1
  let hold = opts.hold
  let poof = false
  if (cur) {
    const here = whereAt(planOf(cur), now - cur.startAt)
    p = here.p
    face = here.face
    poof = here.pose === 'ride'
    const left = cur.hold ? cur.startAt + cur.hold.ms - now : 0
    if (!hold && cur.hold && (cur.hold.pose === 'notice' || cur.hold.sign) && left > 0) hold = { ...cur.hold, ms: left }
  }
  const n = await currentNeeds($)
  const tr = await traces($)
  const id = (cur?.id ?? 0) + 1
  const seg: Segment = {
    id, seed: (Math.imul(Math.floor(now) % 2147483647, 2654435761) ^ Math.imul(id, 40503)) >>> 0, startAt: now, startP: p, startFace: face,
    mode: await desiredMode($), width: lastWidth, castle: tr.castle, shells: tr.shells, golden: tr.golden,
    food: n.food, fun: n.fun, energy: n.energy, timeOfDay: timeOfDay(hourOf(now)),
    weather: (await read($, weather))?.kind ?? 'clear',
    shore: shoreAt((await read($, tide))?.level ?? null, now),
    ride: await wearing($),
    ...(tr.layout === undefined ? {} : { layout: tr.layout }),
    ...(tr.earned === undefined ? {} : { earned: tr.earned }),
    ...(hold ? { hold } : {}), ...(opts.first ? { first: opts.first } : {}), ...(opts.haul ? { haul: opts.haul } : {}), ...(opts.isLeaving ? { isLeaving: true } : {}), ...(poof ? { poof } : {}),
  }
  await update($, life, () => seg)
  const pl = planOf(seg)
  for (const ev of pl.events) $.clock.after(Math.max(0, ev.t), () => void lifeEvent($, id, ev))
  $.clock.after(Math.max(1000, pl.duration), () => void nextSegment($, id))
}

async function nextSegment($: EngineInterface, id: number): Promise<void> {
  if ((await read($, life))?.id === id) await startSegment($)
}

// A moment of its plan: a line to say, a castle stage, a shell for the pile. Only
// while that segment is still the one playing, and only once.
async function lifeEvent($: EngineInterface, id: number, ev: LifeEvent): Promise<void> {
  const seg = await read($, life)
  if (!seg || seg.id !== id) return
  if (ev.kind === 'say' && ev.moment) return say($, ev.moment === 'ride' ? `ride-${seg.ride ?? 'plain'}` : ev.moment)
  if (ev.kind === 'tidy') {
    await update($, turnWork, () => [])
    return
  }
  if (ev.kind === 'rest') {
    await update($, stretchedSeg, () => seg.id)
    return
  }
  const now = await $.clock.now()
  const key = segKey(seg)
  if (ev.kind === 'build') {
    const c = nextCastle(await $.store.get(KEY.castle), dayKey(now), key)
    if (c) await $.store.set(KEY.castle, c)
  } else if (ev.kind === 'shell') {
    const which = ev.isGolden ? KEY.golden : KEY.shells
    const sh = nextShells(await $.store.get(which), key)
    if (sh) await $.store.set(which, sh)
    if (sh?.count === KING_SHELLS && !ev.isGolden) await $.ui.toast(`${KING_SHELLS} shells! The crown is yours: /crab king`)
  }
}

// Changes of mode that no event announces: dozing off, night falling, a break due.
async function maybeShift($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const cur = await read($, life)
  if (cur?.hold && now < cur.startAt + cur.hold.ms) return
  if (!cur || cur.mode !== (await desiredMode($))) await startSegment($)
}

async function showProp($: EngineInterface, prop: Prop, now: number): Promise<void> {
  const cur = await read($, antic)
  const isOn = !!cur && cur.until > now
  const next: Antic = isOn && cur.prop === prop ? { ...cur, until: now + PROP_MS }
    : isOn && now - cur.since < PROP_SWITCH_MS ? { ...cur, until: Math.max(cur.until, now + PROP_MS) }
      : { prop, since: now, until: now + PROP_MS }
  await update($, antic, () => next)
  const until = next?.until ?? 0
  $.clock.after(PROP_MS, () => void update($, antic, a => (a && a.until <= until ? null : a)))
}

// A look at the lines soon, so a burst of spawns is one look.
function lookAtLines($: EngineInterface): void {
  if (isLookDue) return
  isLookDue = true
  $.clock.after(LINES_MS, () => {
    isLookDue = false
    void checkLines($)
  })
}

// One look at a time: two at once would each find the same line come home, and land its catch twice.
// A look asked for meanwhile is made right after, so no catch waits for the next timer.
let isLooking = false
let isLookQueued = false

async function checkLines($: EngineInterface): Promise<void> {
  if (isLooking) {
    isLookQueued = true
    return
  }
  isLooking = true
  try {
    await lookOnce($)
  } finally {
    isLooking = false
    if (isLookQueued) {
      isLookQueued = false
      void checkLines($).catch(() => undefined)
    }
  }
}

async function lookOnce($: EngineInterface): Promise<void> {
  const before = await read($, rods)
  const agents = await $.agent.list().catch(() => null)
  if (!agents) return
  const { rods: out, hauls } = reconcile(before, agents)
  if (!sameRods(before, out)) await update($, rods, () => out)
  if (out.length && !watcher) {
    watcher = $.clock.every(WATCH_MS, () => {
      void checkLines($)
    })
  } else if (!out.length) {
    watcher?.cancel()
    watcher = null
  }
  const now = await $.clock.now()
  if (hauls.length) await landHauls($, hauls, out.length)
  else if (out.some(r => !before.some(b => b.id === r.id)) && now - lastCast >= CAST_GAP_MS) {
    lastCast = now
    await startSegment($, { first: 'cast' })
  }
}

// It reels in, then says so once the catch has landed. The timer stands apart from the
// plan, so the news still comes if something cuts the walk to the water short.
async function landHauls($: EngineInterface, hauls: readonly CatchKind[], left: number): Promise<void> {
  const fish = hauls.filter(h => h === 'fish').length
  const kept = await $.store.get(KEY.fish)
  await $.store.set(KEY.fish, (typeof kept === 'number' ? kept : 0) + fish)
  if (fish) await saveNeeds($, gain(await currentNeeds($), { fun: 3 }))
  const haul: CatchKind = fish ? 'fish' : 'boot'
  await startSegment($, { first: 'reel', haul })
  const seg = await read($, life)
  const landing = seg ? (planOf(seg).marks.find(m => m.kind === 'catch')?.t1 ?? 0) : 0
  $.clock.after(Math.max(1, landing), async () => {
    const isSigned = await holdUp($, haul, { time: left ? `${left} still out` : 'all in', isAlways: true })
    if (!isSigned) await say($, haul === 'fish' ? 'caught' : 'lost', true)
  })
}

// Null where no home is known: roaming then stays off rather than write at the root of the disk.
async function beachDir($: EngineInterface): Promise<string | null> {
  // Each name written out: the engine lists which variables a mod reads.
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)
  const home = await $.env.get('HOME').catch(() => undefined)
  const userProfile = await $.env.get('USERPROFILE').catch(() => undefined)
  return beachFolder(configDir, home, userProfile)
}

// A window that shows nothing, or a crab that's hiding or stepped aside, can't have it.
async function canHoldCrab($: EngineInterface): Promise<boolean> {
  if ((await read($, isHidden)) || !(await $.session.surfaces()).length) return false
  const { value: flow } = await $.state.get(savvyFlow)
  return !flow
}

async function settleOnBeach($: EngineInterface, dir: string, now: number): Promise<void> {
  beachOf.slot ||= await read($, beachSlot)
  if (beachOf.slot) {
    const mine = parseBeach(await $.fs.read(`${dir}/${beachOf.slot}`).catch(() => ''), beachOf.slot)
    // Another session started at the same moment and took this file.
    if (mine && mine.token !== beachOf.token && beachOf.token && now - mine.at < ROAM_MS * 3) beachOf.slot = ''
  }
  if (!beachOf.slot) {
    beachOf.slot = pickSlot((await $.fs.list(dir).catch(() => [])).filter(f => !badSlots.has(f.name)), now)
    beachOf.token = `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`
  }
  if ((await read($, beachSlot)) !== beachOf.slot) {
    const slot = beachOf.slot
    await update($, beachSlot, () => slot)
  }
  if (!beachOf.repo) beachOf.repo = folderName((await $.session.repo().catch(() => null))?.root ?? (await $.session.cwd()))
}

// A slot that can't be written (a folder of that name, a file locked away) is let go, so the next look picks another.
async function dropSlot($: EngineInterface): Promise<void> {
  if (beachOf.slot) badSlots.add(beachOf.slot)
  beachOf.slot = ''
  beachOf.token = ''
  await update($, beachSlot, () => '')
}

async function writeBeach($: EngineInterface, dir: string, at: number, canHold: boolean): Promise<BeachRecord> {
  const beach: BeachRecord = { slot: beachOf.slot, token: beachOf.token, at, repo: beachOf.repo, personAt: beachOf.personAt, doneAt: beachOf.doneAt, ...(beachOf.isNeeds ? { isNeeds: true } : {}), canHold }
  await $.fs.write(`${dir}/${beachOf.slot}`, JSON.stringify(beach))
  return beach
}

// Only files that changed are read, and a half-written one keeps its last good reading.
async function readOthers($: EngineInterface, dir: string, now: number): Promise<BeachRecord[]> {
  const files = (await $.fs.list(dir)).filter(f => isBeachFile(f) && f.name !== beachOf.slot && now - f.mtimeMs < FRESH_MS)
  for (const file of files) {
    if (others.get(file.name)?.mtimeMs === file.mtimeMs) continue
    const beach = parseBeach(await $.fs.read(`${dir}/${file.name}`).catch(() => ''), file.name)
    if (beach) others.set(file.name, { mtimeMs: file.mtimeMs, beach })
  }
  const names = new Set(files.map(f => f.name))
  for (const name of others.keys()) if (!names.has(name)) others.delete(name)
  return [...others.values()].map(o => o.beach)
}

// Moves the crab only when the holder changes: a write here redraws, and this runs every 3 seconds.
async function followCrab($: EngineInterface, holder: BeachRecord | null, note: string | null): Promise<void> {
  const away = await read($, crabAway)
  const where = holder && holder.slot !== beachOf.slot ? whereCrabIs(holder.repo, beachOf.repo) : null
  if (where !== away) {
    await update($, crabAway, () => where)
    if (where && !away) await startSegment($, { isLeaving: true })
    else if (!where) await startSegment($, { first: 'arrive' })
  }
  if (note !== (await read($, roamNote))) await update($, roamNote, () => note)
}

async function roamTick($: EngineInterface): Promise<void> {
  if (isRoamBusy) return
  isRoamBusy = true
  try {
    const now = await $.clock.now()
    const dir = await beachDir($)
    if (!dir) return
    await settleOnBeach($, dir, now)
    const canHold = await canHoldCrab($)
    const mine = await writeBeach($, dir, now, canHold).catch(async (err: unknown) => {
      await dropSlot($)
      throw err
    })
    const beaches = [mine, ...(await readOthers($, dir, now))]
    const holder = holderOf(beaches, now)
    const finished = holder?.slot === beachOf.slot ? finishedElsewhere(beaches, holder, now) : null
    await followCrab($, holder, finished ? wantsNote(finished) : null)
  } catch {
    // The folder can't be reached: it stays where it is and tries again.
  } finally {
    isRoamBusy = false
  }
}

async function claimCrab($: EngineInterface, why: 'person' | 'done' | 'needs'): Promise<void> {
  if (!rover) return
  const now = await $.clock.now()
  if (why === 'person') beachOf.personAt = now
  else {
    beachOf.doneAt = now
    beachOf.isNeeds = why === 'needs'
  }
  await roamTick($)
}

// Roaming is one choice for all your sessions: each picks it up here within a minute.
async function syncRoam($: EngineInterface): Promise<void> {
  const isOn = (await readStore($, KEY.roam, false)) && (await $.session.surfaces()).length > 0
  if (isOn && !rover) {
    rover = $.clock.every(ROAM_MS, () => {
      void roamTick($)
    })
    void roamTick($)
  } else if (!isOn && rover) {
    rover.cancel()
    rover = null
    await followCrab($, null, null)
    await leaveBeach($)
  }
}

// Closing, or roaming switched off: the others needn't wait for this file to go stale.
async function leaveBeach($: EngineInterface): Promise<void> {
  const dir = await beachDir($)
  if (dir && beachOf.slot) await writeBeach($, dir, 0, false).catch(() => undefined)
}

/** How weather.ts hands the sky back: it touches no atom itself. */
const showWeather = ($: EngineInterface) => async (w: WeatherNow): Promise<void> => {
  await update($, weather, () => w)
}

async function minuteTick($: EngineInterface): Promise<void> {
  await refreshWeather($, showWeather($))
  await syncRoam($)
  if ((await read($, rods)).length) await checkLines($)
  await checkBreak($)
  await tickNeeds($)
  await maybeShift($)
}

/** A speech bubble. `isAsked` bubbles answer the person and skip the rate limit. */
async function say($: EngineInterface, moment: Moment, isAsked = false, time?: string): Promise<void> {
  const mode = await read($, bubbleMode)
  if (mode === 'off') return
  const now = await $.clock.now()
  if (!isAsked && now - (await read($, lastBubbleAt)) < (BUBBLE_GAP[mode] ?? 15 * MIN)) return
  if (!isAsked && (heldSign(await read($, life), now) || (await read($, needsYou)) || (await breakSign($, now, await read($, life))))) return
  await showBubble($, line(moment, now / 1000, { name: await read($, petName), time }), now, BUBBLE_MS)
  // Only unprompted lines count toward the quiet time: answering you never uses it up.
  if (!isAsked) await update($, lastBubbleAt, () => now)
}

// The break's sign, once it has reached home to stretch.
async function breakSign($: EngineInterface, now: number, seg: Segment | null): Promise<string | null> {
  const b = await read($, breaks)
  if ((await read($, areSignsOff)) || (await read($, areBreaksOff)) || !isBreakDue(b, now, cfg.breakMs)) return null
  if (seg?.mode !== 'stretch' || (await read($, stretchedSeg)) !== seg.id) return null
  return signLine(breakKind(b.streakStart, now, cfg.breakMs), b.streakStart / 1000)
}

async function showBubble($: EngineInterface, text: string, now: number, ms: number): Promise<void> {
  const until = now + ms
  await update($, bubble, () => ({ text, until }))
  $.clock.after(ms, () => {
    void update($, bubble, b => (b && b.until <= until ? null : b))
  })
}

// Your first message of the day, in any session, gets today's theme. It counts as an
// unprompted line, so a "late" line right after doesn't talk over it.
async function greet($: EngineInterface): Promise<void> {
  if ((await read($, bubbleMode)) === 'off') return
  const now = await $.clock.now()
  const today = dayKey(now)
  if ((await $.store.get(KEY.greeted)) === today) return
  await $.store.set(KEY.greeted, today)
  await showBubble($, themeLine(await todays($), holiday(new Date(now))), now, GREET_MS)
  await update($, lastBubbleAt, () => now)
}

async function saveNeeds($: EngineInterface, n: Needs): Promise<void> {
  await update($, needs, () => n)
  await $.store.set(KEY.needs, n)
}

// The store is the source of truth, so two open sessions don't double the decay.
async function currentNeeds($: EngineInterface): Promise<Needs> {
  const stored = await $.store.get(KEY.needs)
  return isNeeds(stored) ? stored : ((await read($, needs)) ?? freshNeeds(await $.clock.now()))
}

async function tickNeeds($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const hour = hourOf(now)
  let n = tick(await currentNeeds($), now, { isWorking: isTurnRunning, isLate: hour >= 23 || hour < 5 })
  const b = await read($, breaks)
  if (!isTurnRunning && b.lastActive > 0 && now - b.lastActive >= IDLE_MS && (await read($, restedAt)) < b.lastActive) {
    n = rest(n, now - b.lastActive)
    await update($, restedAt, () => now)
  }
  await saveNeeds($, n)
  if (isHungry(n)) await say($, 'hungry')
  else if (isSleepy(n)) await say($, 'sleepy')
}

async function doCare($: EngineInterface, what: Care): Promise<string> {
  stirredAt = await $.clock.now()
  if (await read($, crabAway)) {
    await claimCrab($, 'person')
    return `${await read($, petName)} is on its way.`
  }
  const now = await $.clock.now()
  const n = await currentNeeds($)
  const next = care(n, what, now)
  if (!next) {
    await say($, what === 'feed' ? 'full' : what === 'play' ? 'tired' : 'pettedAgain', true)
    return `${what === 'feed' ? 'Still full' : what === 'play' ? 'Catching its breath' : 'Already beaming'}: try again in ${fmtDuration(cooldownLeft(n, what, now))}.`
  }
  await saveNeeds($, next)
  await react($, what === 'feed' ? 'eat' : what === 'play' ? 'play' : 'love', CARE_MS)
  await say($, what === 'feed' ? 'fed' : what === 'play' ? 'played' : 'petted', true)
  return `${await read($, petName)} ${what === 'feed' ? 'ate a shrimp' : what === 'play' ? 'chased the ball' : 'enjoyed that'}.`
}

async function checkBreak($: EngineInterface): Promise<void> {
  if (await read($, areBreaksOff)) return
  const now = await $.clock.now()
  if (isTurnRunning) await update($, breaks, b => ({ ...b, lastActive: now }))
  const b = await read($, breaks)
  if (b.streakStart && !isTurnRunning && now - b.lastActive >= IDLE_MS) {
    await update($, breaks, prev => ({ ...prev, streakStart: 0, toastedFor: 0 }))
    return
  }
  if (!isBreakDue(b, now, cfg.breakMs)) return
  const kind = breakKind(b.streakStart, now, cfg.breakMs)
  const dueAt = Math.max(b.streakStart + (kind === 'walk' ? 2 : 1) * cfg.breakMs, b.snoozedUntil)
  if (b.toastedFor >= dueAt) return
  await update($, breaks, prev => ({ ...prev, toastedFor: now }))
  $.ui.toast(`${fmtDuration(now - b.streakStart)} in. ${kind === 'walk' ? 'Time for a walk' : 'Stretch break'}? (/crab snooze for 30 min)`)
}

async function snooze($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  await update($, breaks, b => ({ ...b, snoozedUntil: now + SNOOZE_MS }))
  await maybeShift($)
}

// Where compactions come for this window. The summary is counted locally and sends nothing.
// When the summary can't be read (a surface that has none yet, a call that failed), the whole window stands in
// for the engine's line. That is a guess, kept only until the summary can be read: asked for again now and then,
// so one failed read does not leave the sea scaled to the wrong line for the rest of the session.
let linesTriedAt = -Infinity

async function linesFor($: EngineInterface, window: number): Promise<NonNullable<TideLines>> {
  const known = await read($, tideLines)
  const now = await $.clock.now()
  const isTriedLately = now >= linesTriedAt && now - linesTriedAt < COUNT_EVERY_MS
  if (known?.window === window && (!known.isGuessed || isTriedLately)) return known
  linesTriedAt = now
  const counted = (await $.session.usage({ breakdown: 'summary' }).catch(() => null))?.context.breakdown
  noteBreakdown(!!counted)
  const isIdleOff = counted?.isAutoCompactEnabled === false || (await $.settings.read({ key: 'idleCompaction' }).catch(() => undefined)) === false
  const minimum = Number(await $.env.get('CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS').catch(() => undefined))
  const lines: NonNullable<TideLines> = { window, full: counted?.autoCompactThreshold ?? window, idleMark: isIdleOff ? null : minimum > 0 ? Math.max(IDLE_FLOOR, minimum) : IDLE_MARK, ...(counted ? {} : { isGuessed: true }) }
  const isSame = known?.window === lines.window && known.full === lines.full && known.idleMark === lines.idleMark && !!known.isGuessed === !!lines.isGuessed
  if (!isSame) await update($, tideLines, () => lines)
  return lines
}

/** Once the sea has gone well back, the signs may come again. */
async function rearmTide($: EngineInterface, level: number): Promise<void> {
  if (level >= TIDE_REARM) return
  await update($, contextWarned, () => false)
  await update($, contextHinted, () => false)
  compactTip = { isShown: false, tries: 0 }
}

// The ready /compact offered for this fill of the context: once shown, or after two tries the box was busy.
let compactTip = { isShown: false, tries: 0 }

/**
 * At a good moment to compact, or with the sea near the top, a /compact that says what to keep waits
 * dim in the empty prompt box: Tab takes it, and you still press Enter. Turn end is when the box can show it.
 */
async function suggestCompact($: EngineInterface): Promise<void> {
  if (compactTip.isShown || compactTip.tries >= 2 || (await read($, areTipsOff))) return
  if (!(await read($, contextHinted)) && !(await read($, contextWarned))) return
  compactTip.tries++
  const shown = await $.prompt.suggest({ text: compactKeep(await read($, logbook)) }).catch(() => null)
  if (shown?.isShown) compactTip.isShown = true
}

// The hourglass: the usage limit on a subscription, or the budget on API billing. A sign at 80% and at 95%, once each per window.
async function refreshUsage($: EngineInterface, limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[], usd: number | undefined): Promise<void> {
  const now = await $.clock.now()
  const next = nextUsage(await read($, usage), limits, usd, cfg.budgetUsd, now)
  const mark = usageMark(next)
  await update($, usage, () => (next && mark !== null ? { ...next, signed: mark } : next))
  await retimeFire($, limits)
  if (!next || mark === null || (await read($, isHourglassOff))) return
  const words = usageSign(next, now)
  if (await read($, areSignsOff)) $.ui.toast(`${next.kind === 'budget' ? 'Budget' : 'Usage limit'} at ${words}.`)
  else await plantSign($, next.kind, mark >= 95 ? CONTEXT_SIGN_MS : SIGN_MS, words)
}

/**
 * A fire lit on five minutes because the limit windows had not come yet (the desktop app and VS Code can send
 * them late) gets the subscription's hour once they show, counted from when it was lit. Only a fire lit as an
 * API key's, and only once the windows name a plan, so a session on a real key reads nothing more here.
 */
async function retimeFire($: EngineInterface, limits: readonly Limit[]): Promise<void> {
  const cur = await read($, cache)
  if (!cur || cur.why !== 'api' || cur.isCompacted || !limits.some(l => l.kind !== 'spend_limit')) return
  const next = retimed(cur, await cacheTtl($, limits), await $.clock.now())
  if (next === cur) return
  // The five-minute life's cooling sign or cold tip is old news for the hour's.
  if (cur.nudged || cur.coldTipped) await update($, plantedSign, p => (p?.kind === 'cache' || p?.kind === 'cold' ? null : p))
  await update($, cache, () => next)
  await keepCache($)
  await tendFire($)
}

// What the session costs: Claude Code's dollar total, and a sign at $5, $10, $25, $50, $100, then every 100,
// once each. Not while a budget hourglass counts the same money, which has its own signs.
async function refreshSpend($: EngineInterface, limits: readonly { kind: string }[], usd: number | undefined): Promise<void> {
  const prev = await read($, spend)
  const measured = measureSpend(prev, limits, usd)
  const mark = measured.usd === null ? null : nextMilestone(measured.usd, measured.signed)
  const next = mark === null ? measured : { ...measured, signed: mark }
  if (next !== prev) await update($, spend, () => next)
  if (mark === null || (await read($, isSpendOff)) || (cfg.budgetUsd > 0 && !next.isEstimate)) return
  const words = spendSign(mark, next.isEstimate)
  if (!(await holdUp($, 'spend', { time: words }))) $.ui.toast(`${words} so far this session${next.isEstimate ? ', at API prices' : ''}. /crab cost has the details.`)
}

// The prompt cache as a campfire. Each request of the main conversation keeps it warm for its lifetime, which
// Claude Code picks from the environment, the promptCacheTtl setting or the plan; read here the same way.
// The limit windows are the ones handed in, else a reading's, which counts those kept from earlier: the event
// that lit the fire may have come without them.
async function cacheTtl($: EngineInterface, given?: readonly Limit[]): Promise<ReturnType<typeof ttlOf>> {
  const limits = given ?? (await takeReading($)).limits
  // Each name written out: the engine lists which variables a mod reads.
  return ttlOf({
    force5m: await $.env.get('FORCE_PROMPT_CACHING_5M').catch(() => undefined),
    env: await $.env.get('CLAUDE_CODE_PROMPT_CACHE_TTL').catch(() => undefined),
    setting: await $.settings.read({ key: 'promptCacheTtl' }).catch(() => undefined),
    enable1h: await $.env.get('ENABLE_PROMPT_CACHING_1H').catch(() => undefined),
    limits,
  })
}

/** A request of the main conversation just went out or came back: the fire is fed and the clock starts again. */
async function feedFire($: EngineInterface, model?: string): Promise<void> {
  const now = await $.clock.now()
  const ttl = await cacheTtl($)
  const tokens = (await read($, tide))?.tokens ?? 0
  // Warm again: a cooling sign still standing is old news.
  const prev = await read($, cache)
  // Told by its kind: its end is worked out from two readings of the clock, which are seldom the same millisecond.
  if (prev?.nudged || prev?.coldTipped) await update($, plantedSign, p => (p?.kind === 'cache' || p?.kind === 'cold' ? null : p))
  await update($, cache, (c): Cache => ({ at: now, ttlMs: ttl.ms, why: ttl.why, tokens: tokens || c?.tokens || 0, model: model || c?.model || '', nudged: false, fire: 'blaze' }))
  await keepCache($)
  await tendFire($)
}

// The project folder this session works in: kept fires are filed under it.
let folder = ''

/** The fire as it stands, kept for this folder, so a restart of Claude Code finds it again. */
async function keepCache($: EngineInterface): Promise<void> {
  if (!folder) return
  const now = await $.clock.now()
  const kept = keepFire(await $.store.get(KEY.fires), folder, await read($, cache), now)
  await $.store.set(KEY.fires, kept).catch(() => undefined)
}

/** A fresh start that finds this conversation's fire still burning lights it again. */
async function relight($: EngineInterface): Promise<void> {
  if (!folder || (await read($, cache))) return
  const now = await $.clock.now()
  const c = relit(await $.store.get(KEY.fires), folder, (await read($, tide))?.tokens ?? null, now)
  if (c) await update($, cache, () => c)
}

// Only the newest timer counts: each feeding starts a new one.
let fireGen = 0

/**
 * Keeps the picture in step with the clock and puts up the cooling sign when it's due: redraws when the fire
 * changes, then sleeps until the next moment anything can change. A reload calls it again from session.start.
 */
async function tendFire($: EngineInterface): Promise<void> {
  const gen = ++fireGen
  const now = await $.clock.now()
  const cur = await read($, cache)
  if (!cur) return
  const fire = fireOf(cur, now)
  if (fire !== cur.fire) await update($, cache, c => (c ? { ...c, fire } : c))
  const flag = await read($, needsYou)
  if (shouldNudge(cur, now, isTurnRunning && !flag)) {
    await update($, cache, c => (c ? { ...c, nudged: true } : c))
    if (!(await read($, isCacheOff))) await nudgeCooling($, cur, now)
  }
  // Gone cold with a big context and nothing running: compacting now throws no warm cache away. Not where the
  // engine compacts an idle conversation by itself (a mark on the sand, on the one-hour cache).
  const idleCompacts = cur.ttlMs >= TTL_1H && typeof (await read($, tide))?.mark === 'number'
  if (shouldTipCold(cur, now, isTurnRunning, idleCompacts)) {
    await update($, cache, c => (c ? { ...c, coldTipped: true } : c))
    if (!(await read($, isCacheOff))) await tipCold($, cur, now)
  }
  const next = nextChangeAt(cur, now)
  if (next !== null) $.clock.after(Math.max(1000, next - now), () => void (gen === fireGen && tendFire($)))
}

/**
 * The cold tip: a sign in the sand while the ashes lie, and the ready /compact in the empty prompt box, where
 * tips are on. Silent otherwise: /crab cache says the same when asked.
 */
async function tipCold($: EngineInterface, c: NonNullable<Cache>, now: number): Promise<void> {
  if (!(await read($, areSignsOff))) await plantSign($, 'cold', Math.max(1000, coldAt(c) + ASHES_MS - now))
  if (compactTip.isShown || (await read($, areTipsOff))) return
  const shown = await $.prompt.suggest({ text: compactKeep(await read($, logbook)) }).catch(() => null)
  if (shown?.isShown) compactTip.isShown = true
}

/**
 * The cooling sign: in the sand, unless a sign that matters more stands there or signs are off; then a toast
 * says it. With signs and bubbles both off (/crab mode quiet), the fire alone tells.
 */
async function nudgeCooling($: EngineInterface, c: NonNullable<Cache>, now: number): Promise<void> {
  const left = coldAt(c) - now
  const planted = await read($, plantedSign)
  const signsOff = await read($, areSignsOff)
  if (!signsOff && !(planted && planted.until > now)) {
    await plantSign($, 'cache', left, inWords(left))
    return
  }
  if (signsOff && (await read($, bubbleMode)) === 'off') return
  $.ui.toast(`Prompt cache cools ${inWords(left)}: a prompt after that writes ${rewriteText(c, (await read($, spend)).isEstimate)} to the cache again. /crab cache has the details.`)
}

/**
 * One reading of the figures: the poll asked once, merged with the event's figures when there are some and
 * with the limit windows kept from earlier. What is kept is stored again only when it changed. The poll's
 * record for /crab debug is always new; the event's only when an event came, so a reading without one
 * leaves the last event's record standing.
 */
async function takeReading($: EngineInterface, sent?: Received): Promise<Reading> {
  const answer = await $.session.usage().catch(() => null)
  const polled = answer ? figuresOf(answer) : null
  const now = await $.clock.now()
  const kept = await read($, limitsKept)
  const reading = mergeReading(sent, polled, kept, now)
  const keep = keepLimits(kept, reading, now)
  if (JSON.stringify(keep) !== JSON.stringify(kept)) await update($, limitsKept, () => keep)
  probe.polled = polled ? { ...carriedOf(sizeOf(polled.context?.tokens), polled), breakdown: probe.polled && probe.polled !== 'failed' ? probe.polled.breakdown : undefined } : 'failed'
  if (sent) probe.sent = carriedOf(sizeOf(sent.context?.tokens), sent)
  probe.limitsFrom = reading.limitsFrom
  // Where windows last actually arrived: a reading that only kept them leaves this as it was.
  if (reading.hasLeft) probe.limitsCame = null
  else if (reading.limitsFrom === 'event' || reading.limitsFrom === 'poll') probe.limitsCame = { from: reading.limitsFrom, at: now }
  return reading
}

// The context as a tide; the plain call is free. Warns once per session near the top.
// The size comes from the first source that has one: the measurement the engine just sent, the plain usage,
// then the local count. Some surfaces (VS Code among them) can leave the plain size out for a whole session,
// and the local count, made on this machine and sending nothing, still has it. Where the poll answers
// nothing at all, the event's figures still move the hourglass and the spend, and the sea too.
async function refreshContext($: EngineInterface, sent?: Received, isCountDue = false): Promise<void> {
  const reading = await takeReading($, sent)
  // A reading without the cost goes by the last cost seen: the money went uncounted, not back. A new
  // conversation (/clear) forgets that cost, and its budget hourglass goes with it.
  await refreshUsage($, reading.limits, reading.usd ?? (await read($, spend)).usd ?? undefined)
  await refreshSpend($, reading.limits, reading.usd)
  const now = await $.clock.now()
  const fromEvent = reading.tokensFrom === 'event' ? reading.tokens : null
  // What the last measurement carried: a reading with no event leaves it standing.
  if (sent) probe.event = fromEvent
  probe.usage = probe.polled && probe.polled !== 'failed' ? probe.polled.size : null
  // The window the reading names, else the last one known.
  if (reading.window !== null) probe.window = reading.window
  let tokens = reading.tokens
  let isCounted = false
  if (tokens === null) {
    // Counting the whole conversation takes a moment: at most every so often, unless a turn just ended.
    if (!isCountDue && now - probe.countedAt < COUNT_EVERY_MS) return
    const counted = await localCount($)
    probe.countedAt = now
    if (counted === null) return
    tokens = counted
    isCounted = true
  }
  // With no window known yet there is nothing to scale the sea by.
  const window = probe.window
  if (!window) return
  const lines = await linesFor($, window)
  // Idle compaction needs the one-hour cache. Limit windows are our stand-in for a subscription that has it.
  const mark = reading.limits.length ? lines.idleMark : null
  const level = tideOf(tokens, lines.full, mark)
  probe.used = isCounted ? 'local count' : fromEvent !== null ? 'measurement' : 'usage'
  // The level too: the same tokens fill a smaller window further, after /model.
  await update($, tide, t => (t?.tokens === tokens && t.mark === mark && t.level === level && !!t.isCounted === isCounted ? t : { tokens, level, mark, ...(isCounted ? { isCounted: true } : {}) }))
  await rearmTide($, level)
  await followTide($)
  if (level >= TIDE_WARN && !(await read($, contextWarned))) {
    await update($, contextWarned, () => true)
    const percent = (100 * tokens) / Math.max(1, window)
    if (await read($, areSignsOff)) $.ui.toast(`Context is ${Math.round(percent)}% full. A fresh session soon would help.`)
    else await plantSign($, 'context', CONTEXT_SIGN_MS)
  }
}

/** The local count of the conversation's tokens, or null. Made on this machine; it sends nothing. */
async function localCount($: EngineInterface): Promise<number | null> {
  const breakdown = (await $.session.usage({ breakdown: 'summary' }).catch(() => null))?.context.breakdown
  noteBreakdown(!!breakdown)
  const counted = sizeOf(breakdown?.totalTokens)
  probe.counted = counted
  return counted
}

// The shoreline is part of a segment's plan, so the crab never stands in the sea, and a
// segment lasts minutes (ten while it naps). So when the sea should stand somewhere else, a new
// segment starts from where the crab is now; a held pose finishes first.
async function followTide($: EngineInterface): Promise<void> {
  const cur = await read($, life)
  if (!cur) return
  const now = await $.clock.now()
  const left = cur.hold ? cur.startAt + cur.hold.ms - now : 0
  // Facing you with the flag: the sea moves and it keeps facing you.
  const flag = await read($, needsYou)
  if (left > 0 && flag && cur.hold?.pose === 'look' && cur.startAt >= flag.since) {
    const shore = shoreAt((await read($, tide))?.level ?? null, now)
    if (Math.round(lastWidth * shore) !== Math.round(lastWidth * (cur.shore ?? NO_CONTEXT_SHORE))) await startSegment($, { hold: { pose: 'look', ms: left } })
    return
  }
  if (left > 0) {
    const id = cur.id
    $.clock.after(left, async () => {
      if ((await read($, life))?.id === id) await followTide($)
    })
    return
  }
  const shore = shoreAt((await read($, tide))?.level ?? null, now)
  if (Math.round(lastWidth * shore) === Math.round(lastWidth * (cur.shore ?? NO_CONTEXT_SHORE))) return
  await startSegment($)
}

// A compaction leaves no size until the next reply, but the local count has it as soon as it
// lands, which the plain size going blank shows. It sends nothing, and the sea goes back at once.
async function ebbTide($: EngineInterface, tries = EBB_TRIES): Promise<void> {
  const context = (await $.session.usage().catch(() => null))?.context
  if (!context) return
  if (context.tokens !== undefined) {
    if (tries > 1) $.clock.after(EBB_MS, () => void ebbTide($, tries - 1))
    return
  }
  const tokens = await localCount($)
  if (tokens === null) return
  probe.countedAt = await $.clock.now()
  const lines = await linesFor($, context.window)
  const mark = (await read($, tide))?.mark ?? null
  const level = tideOf(tokens, lines.full, mark)
  await update($, tide, () => ({ tokens, level, mark, isCounted: true }))
  await rearmTide($, level)
  await startSegment($)
}

// /compact has to wait for the turn to end, so this runs then. Once per fill.
async function hintCompact($: EngineInterface): Promise<void> {
  const level = (await read($, tide))?.level ?? null
  if (level === null || level < MARK_TIDE || (await read($, contextHinted))) return
  await update($, contextHinted, () => true)
  if (await read($, areSignsOff)) await say($, 'compact', true)
  else await plantSign($, 'compact', SIGN_MS)
}

// The note for the summarizer, or nothing if the bottle is off or a read fails.
async function bottleNote($: EngineInterface): Promise<string> {
  try {
    return (await readStore($, KEY.logOff, false)) ? '' : logNote(await read($, logbook))
  } catch {
    return ''
  }
}

async function readStore($: EngineInterface, key: string, fallback: boolean): Promise<boolean> {
  const v = await $.store.get(key)
  return typeof v === 'boolean' ? v : fallback
}

async function setFlag($: EngineInterface, which: 'breaks' | 'sound', isOn: boolean): Promise<void> {
  if (which === 'breaks') {
    await update($, areBreaksOff, () => !isOn)
    await $.store.set(KEY.breaksOff, !isOn)
  } else {
    await update($, isSoundOff, () => !isOn)
    await $.store.set(KEY.soundOff, !isOn)
  }
}

async function setBubbles($: EngineInterface, mode: string): Promise<void> {
  await update($, bubbleMode, () => mode)
  await $.store.set(KEY.bubbles, mode)
  // Off is off at once: a bubble still up goes too.
  if (mode === 'off') await update($, bubble, () => null)
}

/**
 * One part of the crab on or off, here and for every later session: its atom where it has one, the store, and
 * whatever has to go with it. The /crab switches and the presets (/crab mode) both come through here.
 */
async function setSwitch($: EngineInterface, name: SwitchName, isOn: boolean): Promise<void> {
  const isOff = !isOn
  switch (name) {
    case 'signs':
      await update($, areSignsOff, () => isOff)
      await $.store.set(KEY.signsOff, isOff)
      if (isOff) {
        await update($, plantedSign, () => null)
        await update($, signQueue, () => [])
      }
      return
    case 'needs':
      await update($, areNeedsOff, () => isOff)
      await $.store.set(KEY.needsOff, isOff)
      if (isOff) await lowerFlag($)
      return
    case 'tips':
      await update($, areTipsOff, () => isOff)
      await $.store.set(KEY.tipsOff, isOff)
      return
    case 'hourglass':
      await update($, isHourglassOff, () => isOff)
      await $.store.set(KEY.hourglassOff, isOff)
      return
    case 'cost':
      await update($, isSpendOff, () => isOff)
      await $.store.set(KEY.spendOff, isOff)
      return
    case 'cache':
      await update($, isCacheOff, () => isOff)
      await $.store.set(KEY.cacheOff, isOff)
      return
    case 'breaks':
    case 'sound':
      await setFlag($, name, isOn)
      return
    case 'log':
      await $.store.set(KEY.logOff, isOff)
      // Off means nothing leaves the session: not to the summarizer, and not to the next session either.
      if (isOff) await $.store.set(KEY.logs, null)
      return
    case 'circles':
      await $.store.set(KEY.circlesOff, isOff)
  }
}

/** Where every switch stands now. */
async function settingsNow($: EngineInterface): Promise<Settings> {
  const talk = await read($, bubbleMode)
  const bubbles: Bubbles = talk === 'often' || talk === 'off' ? talk : 'rare'
  return {
    signs: !(await read($, areSignsOff)), needs: !(await read($, areNeedsOff)), tips: !(await read($, areTipsOff)),
    hourglass: !(await read($, isHourglassOff)), cost: !(await read($, isSpendOff)), cache: !(await read($, isCacheOff)),
    breaks: !(await read($, areBreaksOff)), sound: !(await read($, isSoundOff)),
    log: !(await readStore($, KEY.logOff, false)), circles: !(await readStore($, KEY.circlesOff, false)),
    bubbles, alert: alertOf(await $.store.get(KEY.alert)),
  }
}

/** A preset: every switch it decides is set, and only those that differ are touched. */
async function applyMode($: EngineInterface, mode: 'full' | 'helper' | 'quiet'): Promise<Settings> {
  const cur = await settingsNow($)
  const want = settingsFor(mode, cur)
  for (const name of SWITCHES) if (want[name] !== cur[name]) await setSwitch($, name, want[name])
  if (want.bubbles !== cur.bubbles) await setBubbles($, want.bubbles)
  if (want.alert !== cur.alert) await $.store.set(KEY.alert, want.alert)
  return want
}

/** Your own close of the tank, by its mark or a key, not this plugin's or an unload. */
export const isClosedByYou = (e: PaneCloseInput): boolean => e.id === TANK && e.origin.kind === 'person'

async function setTank($: EngineInterface, isOn: boolean): Promise<void> {
  await update($, isTank, () => isOn)
  await $.store.set(KEY.tank, isOn)
}

async function openTank($: EngineInterface) {
  return $.ui.open({ id: TANK, title: `${await read($, petName)}'s beach` })
}

// The strip stands aside only once the tank is really drawn somewhere.
async function isTankUp($: EngineInterface): Promise<boolean> {
  return (await read($, isTank)) && (await $.ui.panes()).some(p => p.id === TANK && p.isPlaced)
}

// A session that starts in tank mode seats the tank first, then lets the strip go.
async function seatTank($: EngineInterface): Promise<void> {
  await openTank($)
  await update($, isTank, () => true)
}

type View = {
  now: number
  name: string
  costume: Costume
  mood: Mood
  seg: Segment
  prop: Prop | null
  sky: Sky
  hour: number
  look: CrabLook
  n: Needs
  summary: string
  alt: string
  isDue: boolean
  beach: Beach
}

// A new image makes the surface swap it and every animation pick up again, so a redraw
// that changes nothing you can see keeps the one it has. Not for long: if the surface
// drew it afresh, its clock would be running late.
const SCENE_KEEP_MS = 20_000
// By surface too: two surfaces asking in turn would otherwise miss every time.
const scenes = new Map<string, { key: string; at: number; source: string }>()

const sceneOf = (site: 'band' | 'tank', surface: string, v: View, b: Bubble, work: readonly string[], width: number, fit: { height?: number; fill?: boolean } = {}, keepMs = SCENE_KEEP_MS): string => {
  const words = b && b.until > v.now ? b.text : null
  // A held pose ending counts: with Reduce Motion on, only a new image takes it away.
  const isHolding = !!v.seg.hold && v.now < v.seg.startAt + v.seg.hold.ms
  const isGone = whereAt(planOf(v.seg), v.now - v.seg.startAt).pose === 'gone'
  const key = JSON.stringify([v.seg.id, v.seg.startAt, isHolding, isGone, width, fit, v.costume, v.look, words, v.prop, work, v.sky.weather, v.sky.isWindy, v.beach])
  const kept = scenes.get(`${site}:${surface}`)
  if (kept?.key === key && v.now >= kept.at && v.now - kept.at < keepMs) return kept.source
  const source = sceneSvg({ width, ...fit, costume: v.costume, look: v.look, timeOfDay: timeOfDay(hourOf(v.now)), bubble: words, now: v.now, seg: v.seg, prop: v.prop, sky: v.sky, hour: v.hour, work, beach: v.beach })
  scenes.set(`${site}:${surface}`, { key, at: v.now, source })
  return source
}

async function beachFor($: EngineInterface, v: View, size: { columns: number; rows: number }): Promise<string> {
  const b = await read($, bubble)
  return beachCells({ ...size, now: v.now, seg: v.seg, costume: v.costume, timeOfDay: timeOfDay(hourOf(v.now)), sky: v.sky, bubble: b && b.until > v.now ? b.text : null, beach: v.beach, look: v.look })
}

// The repaint timer runs only while a terminal beach is drawn somewhere.
function startPainting($: EngineInterface): void {
  painter ??= $.clock.every(250, () => {
    void repaint($)
  })
}

// No CSS in a terminal: its beach is repainted four times a second, once a second while it naps.
async function repaint($: EngineInterface): Promise<void> {
  if (!rasters.size || isPainting) return
  isPainting = true
  frame++
  try {
    const v = await view($, isTurnRunning)
    if (v.mood === 'nap' && frame % 4) return
    for (const [requestId, size] of rasters) {
      // Gone, resized or not this surface's: the next draw seats it again.
      const done = await $.ui.blit({ requestId, key: RASTER, cells: await beachFor($, v, size), ...size }).catch(() => ({ deny: 'failed' }))
      if (done.deny) rasters.delete(requestId)
    }
    if (!rasters.size) {
      painter?.cancel()
      painter = null
    }
  } finally {
    isPainting = false
  }
}

// VS Code draws the beach as an image whose own clock can fall to a frame a second. While a picture is up there,
// this asks for the drawing again `fps` times a second (once a second while it naps), so the beach moves anyway.
// Not while the band is collapsed, and not once the session has been quiet for a good while: by then the crab
// naps, the image's own clock carries that, and nobody is paying for ten pictures a second through the night.
function startPulse($: EngineInterface, now: number): void {
  if (pulseCfg.mode === 'off' || isAtRest(now)) return
  pulse ??= $.clock.every(Math.round(1000 / pulseCfg.fps), () => {
    void heartbeat($)
  })
}

/** Nothing has happened here for a while and no turn runs: the heartbeat waits for the session to stir. */
const isAtRest = (now: number): boolean => !isTurnRunning && isResting(stirredAt, now)

function stopPulse(): void {
  pulse?.cancel()
  pulse = null
}

/** What VS Code draws this beat: the nudged height, and how long a picture may be kept (none in redraw mode). */
const pulsed = (surface: string, height: number): { height: number; keepMs: number | undefined } =>
  surface !== 'vscode' || pulseCfg.mode === 'off' ? { height, keepMs: undefined }
    : pulseCfg.mode === 'nudge' ? { height: nudged(height, beat), keepMs: undefined }
      : { height, keepMs: 0 }

async function heartbeat($: EngineInterface): Promise<void> {
  if (isBeating) return
  isBeating = true
  try {
    const now = await $.clock.now()
    // Hidden, closed or drawn elsewhere: the next picture VS Code draws starts it again.
    if (pulseCfg.mode === 'off' || now - pictureAt > PULSE_IDLE_MS || isAtRest(now)) return stopPulse()
    pulseTick++
    if (pulseTick % pulseCfg.fps && (await view($, isTurnRunning)).mood === 'nap') return
    beat++
    $.ui.invalidate('ui.render')
  } finally {
    isBeating = false
  }
}

// What the crab is doing right now, shared by the band and the tank.
async function view($: EngineInterface, isWorking: boolean): Promise<View> {
  const now = await $.clock.now()
  const r = await read($, reaction)
  const n = (await read($, needs)) ?? freshNeeds(now)
  const b = await read($, breaks)
  const tod = timeOfDay(hourOf(now))
  const isDue = !(await read($, areBreaksOff)) && isBreakDue(b, now, cfg.breakMs)
  const isAwake = b.lastActive > 0 && now - b.lastActive < AWAKE_MS && tod !== 'night' && !isSleepy(n)
  const away = await read($, crabAway)
  const mood: Mood = away ? 'nap' : r && r.until > now ? r.mood : isDue ? 'stretch' : isWorking ? 'work' : isAwake ? 'wander' : 'nap'
  // Before the session starts its life (a preview, a test), it dozes at home.
  const seg: Segment = (await read($, life)) ?? {
    id: 0, seed: 1, startAt: now, startP: 0, startFace: 1, mode: 'sleep', width: lastWidth, castle: 0, shells: 0,
    food: n.food, fun: n.fun, energy: n.energy, timeOfDay: tod,
  }
  const a = await read($, antic)
  const prop = a && a.until > now && isTurnRunning && !away ? a.prop : null
  // It reaching the water is what takes the crab off the picture.
  await read($, stretchedSeg)
  const doing = (mood === 'wander' || mood === 'work') ? ACT_WORD[whereAt(planOf(seg), now - seg.startAt).act] : undefined
  const choice = await read($, picked)
  const date = new Date(now)
  const w = await read($, weather)
  const costume: Costume = isCostume(choice) ? choice : wornAt(now, w?.kind)
  const sky = skyFor(now, w?.kind ?? 'clear', w?.isWindy ?? false)
  const hour = date.getHours() + date.getMinutes() / 60
  const water = await read($, tide)
  const ctxTired = tirednessOf(water?.level ?? null)
  const tiredness: Tiredness = ctxTired === 'fresh' && isSleepy(n) ? 'tired' : ctxTired
  const look: CrabLook = { tiredness, isGrumpy: petMood(n) === 'grumpy', isHungry: isHungry(n), hasNightcap: tod === 'night' && mood === 'nap' }
  const s = await read($, stats)
  const name = await read($, petName)
  const isPastMark = !!water && water.mark !== null && water.tokens >= water.mark
  const summary = `${fmtDuration(now - (s.startedAt || now))} · ${s.turns} turns · ${s.toolCalls} tool calls${water ? ` · context ${fmtTokens(water.tokens)}${isPastMark ? ', past the mark' : ''}` : ''}`
  const flag = await read($, needsYou)
  const heldNow = (flag ? flagWords(flag.what, flag.since, now) : null) ?? heldSign(seg, now) ?? (await breakSign($, now, seg))
  const sign = away ? null : heldNow
  const isFlag = !!flag && !!sign
  const plantedNow = await read($, plantedSign)
  const signsOn = !(await read($, areSignsOff))
  // With no crab to hold it, news stands in the sand; otherwise the sand says where it went.
  const planted = (away ? heldNow : null) ?? (plantedNow && plantedNow.until > now ? plantedNow.text : null) ?? (signsOn ? (away ?? (await read($, roamNote))) : null)
  const lines = (await read($, rods)).length
  const used = (await read($, isHourglassOff)) ? null : await read($, usage)
  const fire = (await read($, isCacheOff)) ? null : fireOf(await read($, cache), now)
  const beach: Beach = { ...(fire ? { fire } : {}), ...(sign ? { sign } : {}), ...(isFlag ? { isFlag } : {}), ...(planted ? { planted } : {}), ...(used ? { usage: Math.min(1, used.percent / 100) } : {}), ...((await read($, bottleUntil)) > now ? { hasBottle: true } : {}), ...(lines ? { rods: Math.min(MAX_RODS, lines) } : {}), ...(typeof water?.mark === 'number' ? { hasMark: true } : {}) }
  const extra = [tiredness === 'fresh' ? '' : tiredness, look.isGrumpy ? 'grumpy' : '', look.isHungry ? 'hungry' : '', sign ? `holding up ${isFlag ? 'a red flag' : 'a sign'} saying ${sign}` : '', planted ? `beside a sign saying ${planted}` : '', fire ? FIRE_WORD[fire] : '', lines ? `${lines} fishing ${lines === 1 ? 'line' : 'lines'} out` : ''].filter(Boolean)
  const alt = away
    ? `${name}'s beach, empty: ${name} is ${away}${planted && planted !== away ? `, a sign saying ${planted}` : ''}${lines ? `, ${lines} fishing ${lines === 1 ? 'line' : 'lines'} out` : ''}`
    : `${name} the crab, ${costume}, ${MOOD_WORD[mood]}${doing ? `, ${doing}` : ''}${extra.length ? `, ${extra.join(', ')}` : ''}`
  return { now, name, costume, mood, seg, prop, sky, hour, look, n, summary, alt, isDue, beach }
}

// What outlives a session goes back into the state: at the start, and again after /clear empties it.
async function loadChoices($: EngineInterface, options: PluginOptions): Promise<void> {
  const hidden = await readStore($, KEY.hidden, false)
  const breaksOff = await readStore($, KEY.breaksOff, cfg.breakMs === 0)
  const soundOff = await readStore($, KEY.soundOff, options.sound === 'off')
  const signsOff = await readStore($, KEY.signsOff, options.signs === 'off')
  await update($, isHidden, () => hidden)
  await update($, areBreaksOff, () => breaksOff)
  await update($, isSoundOff, () => soundOff)
  await update($, areSignsOff, () => signsOff)
  const needsOff = await readStore($, KEY.needsOff, false)
  const tipsOff = await readStore($, KEY.tipsOff, false)
  const hourglassOff = await readStore($, KEY.hourglassOff, false)
  await update($, areNeedsOff, () => needsOff)
  await update($, areTipsOff, () => tipsOff)
  await update($, isHourglassOff, () => hourglassOff)
  const spendOff = await readStore($, KEY.spendOff, false)
  await update($, isSpendOff, () => spendOff)
  const cacheOff = await readStore($, KEY.cacheOff, false)
  await update($, isCacheOff, () => cacheOff)
  pulseCfg = pulseOf(await $.store.get(KEY.pulse))
  const storedMode = await $.store.get(KEY.bubbles)
  const mode = storedMode === 'often' || storedMode === 'rare' || storedMode === 'off' ? storedMode : options.bubbles === 'often' || options.bubbles === 'off' ? String(options.bubbles) : 'rare'
  await update($, bubbleMode, () => mode)
  const storedName = await $.store.get(KEY.name)
  if (typeof storedName === 'string' && cleanName(storedName)) await update($, petName, () => cleanName(storedName))
  if (await readStore($, KEY.tank, false)) void seatTank($)
}

// What each tool call means for the crab: its prop, the work pile, the logbook, news and moods.
// The crab only watches: a failure in its own bookkeeping, before or after, never stops the call or loses its result.
async function watchTool($: EngineInterface, e: ToolCallInput, next: (e: ToolCallInput) => Promise<ToolCallResult>): Promise<ToolCallResult> {
  await beforeTool($, e).catch(() => undefined)
  const result = await next(e)
  await afterTool($, e, result).catch(() => undefined)
  return result
}

async function beforeTool($: EngineInterface, e: ToolCallInput): Promise<void> {
  await update($, stats, s => ({ ...s, toolCalls: s.toolCalls + 1 }))
  // A tool call is a sign of life, also where a surface reports its turns late or not at all.
  const now = await $.clock.now()
  stirredAt = now
  const prop = PROPS[e.tool]
  if (!e.agentId) {
    if (prop) await showProp($, prop, now)
    await update($, turnWork, w => (w.length >= 15 ? w : [...w, prop ?? 'other']))
  }
}

async function afterTool($: EngineInterface, e: ToolCallInput, result: ToolCallResult): Promise<void> {
  if (result.deny !== undefined) return
  const isError = result.isError === true
  if (EDITS.has(e.tool)) {
    if (isError) return
    const { file_path, notebook_path } = e as { file_path?: unknown; notebook_path?: unknown }
    await update($, logbook, l => logFile(l, String(file_path ?? notebook_path ?? '')))
    isCleanStop = false
    return
  }
  if (e.tool !== 'Bash') {
    const news = toolNewsOf(e.tool)
    if (news && !isError) await holdUp($, news)
    return
  }
  const command = String((e as { command?: unknown }).command ?? '')
  const wasRed = (await read($, logbook)).test === 'failed'
  await update($, logbook, l => logShell(l, command, isError))
  if (!e.agentId) await watchCircles($, command, isError)
  const mood = reactionTo(command, isError)
  if (mood && !e.agentId) isCleanStop = mood !== 'nervous'
  const news = newsOf(command, isError) ?? (TEST.test(command) && !isError && wasRed ? 'green' : null)
  const isSigned = news ? await holdUp($, news) : false
  if (mood) {
    if (!isSigned) await react($, mood)
    if (mood === 'party') {
      await saveNeeds($, gain(await currentNeeds($), { fun: 10 }))
      await say($, 'commit')
    } else if (mood === 'cool') {
      await saveNeeds($, gain(await currentNeeds($), { fun: 5 }))
      await say($, 'testsPass')
    } else {
      await say($, 'testsFail')
    }
  }
}

/**
 * Going in circles (circles.ts): a test or build red three times running, or one command failing three times in
 * a turn, is when a person should step in. A sign in the sand says so, or a toast where signs are off.
 */
async function watchCircles($: EngineInterface, command: string, isError: boolean): Promise<void> {
  const isCheck = TEST.test(command) || BUILD.test(command)
  if (!isCheck && !isError) return
  const cur = await read($, circles)
  const { next, sign } = isCheck ? afterCheck(cur, !isError) : afterFail(cur, command)
  if (next !== cur) await update($, circles, () => next)
  if (!sign || (await readStore($, KEY.circlesOff, false))) return
  if (await read($, areSignsOff)) $.ui.toast(circlesToast(sign))
  else await plantSign($, 'circles', SIGN_MS, sign)
}

/** The log as it stands, kept for this folder's next session (ashore.ts). Not with the bottle switched off. */
async function keepAshore($: EngineInterface): Promise<void> {
  if (!folder || (await readStore($, KEY.logOff, false))) return
  const log = await read($, logbook)
  if (!hasLog(log)) return
  const now = await $.clock.now()
  await $.store.set(KEY.logs, keepLog(await $.store.get(KEY.logs), folder, log, now)).catch(() => undefined)
}

/**
 * A new conversation in a folder where work was left open: a bottle lies at the waterline, the crab says so, and
 * a ready first prompt waits dim in the box. Once per kept log; /crab last shows it any time.
 */
async function washAshore($: EngineInterface): Promise<void> {
  if (!folder || hasLog(await read($, logbook)) || (await readStore($, KEY.logOff, false))) return
  const now = await $.clock.now()
  const stored = await $.store.get(KEY.logs)
  const kept = washedUp(stored, folder, now)
  if (!kept) return
  await $.store.set(KEY.logs, markShown(stored, folder, now))
  const until = now + BOTTLE_MS
  await update($, bottleUntil, () => until)
  $.clock.after(BOTTLE_MS, () => {
    void update($, bottleUntil, u => (u <= until ? 0 : u))
  })
  await say($, 'ashore', true)
  if (await read($, areTipsOff)) return
  // The box may not be ready this early: one more try a moment later.
  const offer = async (): Promise<boolean> => !!(await $.prompt.suggest({ text: ashorePrompt(kept) }).catch(() => null))?.isShown
  if (!(await offer())) $.clock.after(2000, () => void offer())
}

/** What /crab what says: everything on the beach right now, each in a line (legend.ts). */
async function whatText($: EngineInterface): Promise<string> {
  const v = await view($, isTurnRunning)
  const water = await read($, tide)
  const lines = await read($, tideLines)
  const flag = await read($, needsYou)
  const used = (await read($, isHourglassOff)) ? null : await read($, usage)
  const w = await read($, weather)
  return legend({
    name: v.name,
    away: await read($, crabAway),
    sea: water ? { tokens: fmtTokens(water.tokens), full: lines && !lines.isGuessed ? fmtTokens(lines.full) : null, hasMark: typeof water.mark === 'number', isPastMark: water.mark !== null && water.tokens >= water.mark } : null,
    fire: v.beach.fire ?? null,
    cacheWords: cacheStat(await read($, cache), v.now),
    usageWords: used ? usageStat(used, v.now) : null,
    noHourglass: await hourglassWhy($),
    rods: (await read($, rods)).length,
    flag: flag && v.beach.isFlag ? { what: flag.what, waited: waitedWords(flag.since, v.now) } : null,
    held: v.beach.sign && !v.beach.isFlag ? v.beach.sign : null,
    planted: v.beach.planted ?? null,
    hasBottle: !!v.beach.hasBottle,
    work: (await read($, turnWork)).length,
    weather: w && w.kind !== 'clear' ? `${w.kind}${w.isWindy ? ', windy' : ''}` : null,
    costume: v.costume,
    theme: themeAt(v.now),
    isPicked: isCostume(await read($, picked)),
    shells: (await traces($)).shells,
  })
}

export const register: Register = (on, options) => {
  cfg.longMs = numberOption(options, 'longTaskSeconds', 120) * 1000
  cfg.breakMs = numberOption(options, 'breakMinutes', 90) * MIN
  cfg.budgetUsd = numberOption(options, 'budgetUsd', 0)
  cfg.place = clip(String(options.weatherPlace ?? ''), 80)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'crab',
      description: 'Crab buddy: care, tank, weather, cost, costumes and more. /crab help lists every command',
      // Short on purpose: the prompt box shows a line or two of it and cuts the rest. /crab help has them all.
      argumentHint: ARGUMENT_HINT,
    })
    const now = await $.clock.now()
    stirredAt = now
    await loadChoices($, options)
    // A reload lost the timer, and the rods are still out.
    if ((await read($, rods)).length) await checkLines($)
    const met = await $.store.get(KEY.firstMet)
    const metAt = typeof met === 'number' && met > 0 ? met : now
    const hasMet = metAt !== now
    if (metAt === now) await $.store.set(KEY.firstMet, now)
    // A beach keeps what it already earned: only what comes after this count is its own.
    if (typeof (await $.store.get(KEY.earned)) !== 'number') {
      const sh = await $.store.get(KEY.shells)
      await $.store.set(KEY.earned, isShells(sh) ? sh.count : 0)
    }
    // Time away does not starve it; a long enough gap is rest.
    const stored = await $.store.get(KEY.needs)
    await saveNeeds($, isNeeds(stored) ? { ...rest(stored, now - stored.updatedAt), updatedAt: now } : freshNeeds(now))
    let startedAt = now
    try {
      startedAt = (await $.session.usage()).startedAt || startedAt
    } catch {
      // No usage: count from now.
    }
    await update($, stats, s => (s.startedAt ? s : { ...s, startedAt }))
    folder = typeof e.cwd === 'string' ? e.cwd : ''
    await refreshContext($, undefined, true)
    // A restart of Claude Code lost the fire, a reload its timer.
    await relight($)
    await tendFire($)
    if (timeOfDay(hourOf(now)) === 'morning') await say($, 'morning')
    void refreshWeather($, showWeather($))
    await startSegment($)
    await washAshore($)
    await announceNews($, hasMet)
    ticker?.cancel()
    ticker = $.clock.every(MIN, () => {
      void minuteTick($)
    })
    rover?.cancel()
    rover = null
    await syncRoam($)

    return started
  })

  on('command.run', { command: 'crab' }, async ($, e) => {
    stirredAt = await $.clock.now()
    const args = (e.args ?? '').trim()
    const [rawWord = '', ...rest] = args.split(/\s+/)
    const word = rawWord.toLowerCase()
    const value = (rest[0] ?? '').toLowerCase()
    if (word === 'help' || word === '?') return { text: HELP }
    if (word === 'feedback') return { text: await feedbackText($) }
    if (word === 'debug') return { text: await debugText($) }
    if (word === 'feed' || word === 'play' || word === 'pet') return { text: await doCare($, word) }
    if (word === 'name') {
      const name = cleanName(args.slice(rawWord.length))
      if (!name) return { text: `Its name is ${await read($, petName)}. Use /crab name <name> to change it.` }
      await update($, petName, () => name)
      await $.store.set(KEY.name, name)
      await say($, 'named', true)
      return { text: `Your crab is now called ${name}.` }
    }
    if (word === 'off' || word === 'on') {
      const hide = word === 'off'
      await update($, isHidden, () => hide)
      await $.store.set(KEY.hidden, hide)
      return { text: hide ? 'Crab buddy is hiding. /crab on brings it back.' : 'Crab buddy is back.' }
    }
    // Only this session's flag, so closing it mid-restart doesn't leave the crab hidden.
    if (word === 'restart') {
      if (await read($, isHidden)) return { text: "It's already away. /crab on brings it back." }
      await update($, isHidden, () => true)
      $.clock.after(RESTART_MS, async () => {
        if (!(await readStore($, KEY.hidden, false))) await update($, isHidden, () => false)
      })
      return { text: `${await read($, petName)} will be back in ${RESTART_MS / 1000} seconds, freshly drawn.` }
    }
    if (word === 'pulse') {
      if (!value) return { text: pulseText(pulseCfg) }
      const next = pulseFrom(value, pulseCfg)
      if (!next) return { text: `/crab pulse takes nudge, redraw, off, on, or beats a second from 1 to 10. ${pulseText(pulseCfg)}` }
      pulseCfg = next
      await $.store.set(KEY.pulse, next)
      // The next picture starts it again at its new pace, or not at all.
      stopPulse()
      $.ui.invalidate('ui.render')
      return { text: pulseText(next) }
    }
    if (word === 'cost') {
      if (value === 'on' || value === 'off') {
        await setSwitch($, 'cost', value === 'on')
        return { text: value === 'off' ? 'No signs for money spent. /crab cost still tells you.' : 'A sign goes up at $5, $10, $25, $50 and $100 spent, then every $100.' }
      }
      const startedAt = await $.session.usage().then(u => u.startedAt, () => 0)
      return { text: spendDetail(await read($, spend), startedAt, await read($, isSpendOff)) }
    }
    if (word === 'cache') {
      if (value === 'on' || value === 'off') {
        await setSwitch($, 'cache', value === 'on')
        return { text: value === 'off' ? 'No campfire and no cooling sign. /crab cache still tells you.' : 'The campfire shows how warm the prompt cache likely is, and a sign says when it cools.' }
      }
      return { text: cacheDetail(await read($, cache), await $.clock.now(), (await read($, spend)).isEstimate, await read($, isCacheOff)) }
    }
    if (word === 'log') {
      if (value === 'on' || value === 'off') {
        await setSwitch($, 'log', value === 'on')
        return { text: value === 'off' ? 'The bottle stays ashore: summaries get nothing from the crab, and nothing is kept for your next session here. It keeps the log for this one.' : 'Bottle on: the log goes to the summarizer before each compaction, and is kept a week for your next session in this folder (/crab last).' }
      }
      const log = logText(await read($, logbook)) || 'Nothing logged yet.'
      return { text: `${log}\nThe bottle is ${(await readStore($, KEY.logOff, false)) ? 'off' : 'on'}: /crab log on|off.` }
    }
    if (word === 'tank') {
      const opened = await openTank($)
      await setTank($, true)
      if (!opened.isPlaced) return { text: `The tank is open but this surface isn't showing it (${opened.reason}), so the crab stays above the prompt for now. /crab strip cancels.` }
      const where = tankSeat ? `${tankSeat.placement === 'dock' ? 'docked beside the chat' : tankSeat.placement === 'full' ? 'opened full size' : tankSeat.placement === 'widget' ? 'minimized to its small form' : 'above the prompt'}, ${tankSeat.columns} columns wide` : 'just opened'
      return { text: `The crab is in its tank (${where}). /crab strip brings it back above the prompt.` }
    }
    if (word === 'strip') {
      await setTank($, false)
      await $.ui.close({ id: TANK })
      return { text: 'The crab is back above the prompt. /crab tank moves it into its tank.' }
    }
    if (word === 'today') {
      await update($, picked, () => null)
      await startSegment($)
      return { text: `Back to today's costume: ${await todays($)}.` }
    }
    if (word === 'stats') {
      const v = await view($, false)
      const tr = await traces($)
      const fish = await $.store.get(KEY.fish)
      const { temperament } = layoutOf(tr.layout)
      const used = await read($, usage)
      const cost = spendStat(await read($, spend), used?.kind === 'budget')
      const warm = cacheStat(await read($, cache), v.now)
      const waited = waitStat(await $.store.get(KEY.waited), dayKey(v.now))
      return { text: `${v.summary}${used ? ` · ${usageStat(used, v.now)}` : ''}${cost ? ` · ${cost}` : ''}${waited ? ` · ${waited}` : ''} · food ${Math.round(v.n.food)} · fun ${Math.round(v.n.fun)} · energy ${Math.round(v.n.energy)}${warm ? ` · ${warm}` : ''} · ${tr.shells} shells${tr.golden ? ` (+${tr.golden} golden)` : ''}${typeof fish === 'number' && fish > 0 ? ` · ${fish} fish` : ''}${temperament ? ` · ${TEMPERAMENTS[temperament].word}` : ''} · ${themeAt(v.now)}` }
    }
    if (word === 'weather') return { text: await weatherText($, await read($, weather)) }
    if (word === 'what') return { text: await whatText($) }
    if (word === 'sea') {
      const counted = (await $.session.usage({ breakdown: 'summary' }).catch(() => null))?.context.breakdown
      if (!counted) return { text: "The sea can't be counted here yet. /crab stats has the context's size once a reply has come." }
      return { text: seaText(counted, (await read($, tide))?.mark ?? null) }
    }
    if (word === 'last') {
      const now = await $.clock.now()
      const kept = folder ? keptLogs(await $.store.get(KEY.logs), now)[folder] : undefined
      return { text: `${ashoreText(kept ?? null, now)}${(await readStore($, KEY.logOff, false)) ? ' Nothing is kept while the log is off (/crab log on).' : ''}` }
    }
    if (word === 'alert') {
      if (!value) return { text: alertText(alertOf(await $.store.get(KEY.alert))) }
      if (!(ALERTS as readonly string[]).includes(value)) return { text: `Use /crab alert off, chirp, notify or both. ${alertText(alertOf(await $.store.get(KEY.alert)))}` }
      await $.store.set(KEY.alert, value)
      return { text: alertText(value as AlertMode) }
    }
    if (word === 'circles') {
      if (value !== 'on' && value !== 'off') return { text: 'Use /crab circles on or /crab circles off.' }
      await setSwitch($, 'circles', value === 'on')
      return { text: value === 'on' ? 'A sign goes up when the tests fail three times running, or one command fails three times in a turn.' : 'No sign when Claude goes in circles.' }
    }
    if (word === 'mode') {
      if (!value) return { text: modeText(await settingsNow($)) }
      if (!isModeName(value)) return { text: `Use /crab mode full, helper or quiet. ${modeText(await settingsNow($))}` }
      return { text: modeText(await applyMode($, value)) }
    }
    if (word === 'lines') {
      const out = await read($, rods)
      if (!out.length) return { text: 'No lines in the water.' }
      return { text: `${out.length} ${out.length === 1 ? 'line' : 'lines'} in the water:\n${out.map(r => `- ${r.description || 'a subagent'}`).join('\n')}` }
    }
    if (word === 'ride') {
      const mode = await desiredMode($)
      const name = await read($, petName)
      if (mode === 'sleep' || mode === 'stretch') return { text: `${name} is ${mode === 'sleep' ? 'asleep' : 'stretching'}. It'll ride later.` }
      await startSegment($, { first: 'ride' })
      const seg = await read($, life)
      return { text: seg && rideFits(seg) ? `${name} is off on its gadget.` : `There isn't room for the gadget on this strip.` }
    }
    if (word === 'theme') {
      const now = await $.clock.now()
      const choice = await read($, picked)
      const theme = themeAt(now)
      if (isCostume(choice) && choice !== costumeAt(now)) return { text: `Today is ${theme}; this session wears the ${choice} you picked. /crab today switches back.` }
      return { text: `Today is ${theme}.` }
    }
    if (word === 'snooze') {
      await snooze($)
      return { text: 'Break reminder snoozed for 30 minutes.' }
    }
    if (word === 'size') {
      if (!lastBand) return { text: "The strip hasn't been drawn yet." }
      return { text: `Strip on ${lastBand.surface}: ${lastBand.columns} columns (viewport ${lastBand.viewport ?? 'unknown'}), beach drawn ${lastBand.width} px wide.` }
    }
    if (word === 'bubbles') {
      if (value !== 'often' && value !== 'rare' && value !== 'off') return { text: 'Use /crab bubbles often, rare or off.' }
      await setBubbles($, value)
      return { text: `Speech bubbles: ${value}.` }
    }
    if (word === 'roam') {
      if (value !== 'on' && value !== 'off') return { text: 'Use /crab roam on or /crab roam off. On, one crab goes between your windows.' }
      // The windows find each other through files in the Claude folder: with no folder to be found, say so.
      if (value === 'on' && !(await beachDir($))) return { text: "Roaming needs your Claude folder, and none can be found here (no CLAUDE_CONFIG_DIR, HOME or USERPROFILE is set). Every window keeps its own crab." }
      await $.store.set(KEY.roam, value === 'on')
      await syncRoam($)
      return { text: value === 'on' ? 'One crab now: it comes to whichever window you write in, and goes to one that finishes a long task. Your other sessions join within a minute.' : 'Every window keeps its own crab again.' }
    }
    if (word === 'here') {
      if (!rover) return { text: "It's not roaming. /crab roam on turns that on." }
      await claimCrab($, 'person')
      return { text: `${await read($, petName)} is on its way.` }
    }
    if (word === 'where') {
      const away = await read($, crabAway)
      return { text: `${await read($, petName)} is ${away ?? 'here'}.` }
    }
    if (word === 'signs') {
      if (value !== 'on' && value !== 'off') return { text: 'Use /crab signs on or /crab signs off.' }
      await setSwitch($, 'signs', value === 'on')
      return { text: value === 'off' ? 'No more signs: bubbles and toasts carry the news.' : 'Signs are back.' }
    }
    // The helper's switches, each kept across sessions.
    if (word === 'needs' || word === 'tips' || word === 'hourglass') {
      if (value !== 'on' && value !== 'off') return { text: `Use /crab ${word} on or /crab ${word} off.` }
      const isOff = value === 'off'
      await setSwitch($, word, !isOff)
      const said = {
        needs: ['It holds up a red flag while Claude waits for you.', 'No red flag: Claude Code still tells you when it waits.'],
        tips: ['It suggests a ready /compact at a good moment: Tab takes it.', 'No suggestions in the prompt box.'],
        hourglass: ['The hourglass shows your usage limit, or your budget.', 'No hourglass, and no usage signs.'],
      }[word]
      return { text: isOff ? said[1] : said[0] }
    }
    if (word === 'breaks' || word === 'sound') {
      if (value !== 'on' && value !== 'off') return { text: `Use /crab ${word} on or /crab ${word} off.` }
      await setSwitch($, word, value === 'on')
      // A timer set to 0 in the settings stays off: say so rather than promise a reminder that never comes.
      if (word === 'breaks') {
        if (value === 'off') return { text: 'Break reminders are off.' }
        return { text: cfg.breakMs > 0 ? `Break reminders are on (every ${Math.round(cfg.breakMs / MIN)} minutes).` : `Break reminders are on, but breakMinutes is 0 in the settings, so none will come. Set it with /plugin configure crab-buddy@crab-buddy.` }
      }
      if (value === 'off') return { text: 'The done chirp is off.' }
      return { text: cfg.longMs > 0 ? 'The done chirp is on.' : 'The done chirp is on, but longTaskSeconds is 0 in the settings, so no task counts as long. Set it with /plugin configure crab-buddy@crab-buddy.' }
    }
    if (word && !isCostume(word)) {
      return { text: `Unknown option "${word}". Try: what, feed, play, pet, ride, name, stats, cost, cache, sea, last, debug, weather, lines, log, theme, size, tank, strip, snooze, breaks, sound, bubbles, signs, needs, tips, hourglass, circles, alert, mode, roam, here, where, off, on, restart, pulse, today, or a costume (${COSTUMES.join(', ')}). /crab help says what each does.` }
    }
    const { shells } = await traces($)
    if (word === 'king' && shells < KING_SHELLS) return { text: `The crown takes ${KING_SHELLS} shells. ${await read($, petName)} has ${shells}.` }
    const current = (await read($, picked)) ?? (await todays($))
    const others = [...COSTUMES, ...(shells >= KING_SHELLS ? (['king'] as const) : [])].filter(c => c !== current)
    const choice: Costume = isCostume(word) ? word : (others[Math.floor(Math.random() * others.length)] ?? 'plain')
    await update($, picked, () => choice)
    await update($, isHidden, () => false)
    await $.store.set(KEY.hidden, false)
    await startSegment($)
    return { text: `Crab buddy is now the ${choice} for this session.` }
  })

  // A new turn ends any leftover reaction and keeps the work streak going.
  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      isTurnRunning = true
      const now = await $.clock.now()
      seen.turnStart = now
      stirredAt = now
      await update($, reaction, () => null)
      await update($, circles, newTurn)
      await feedFire($)
      await update($, breaks, b =>
        !b.streakStart || now - b.lastActive >= IDLE_MS ? { ...b, streakStart: now, lastActive: now, toastedFor: 0 } : { ...b, lastActive: now },
      )
      const hour = hourOf(now)
      if (hour >= 23 || hour < 5) await say($, 'late')
      await checkBreak($)
      await startSegment($)
    } else {
      lookAtLines($)
    }
    return next(e)
  })

  // Each subagent is a rod: a spawn, its first turn and every end are reasons to look at the lines.
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    lookAtLines($)
    return result
  })

  // The main conversation's turns only: subagents finishing do not set it off.
  on('turn.complete', async ($, e, next) => {
    const used = e.usage
    if (used) {
      const at = await $.clock.now()
      await update($, spend, s => addTurn(s, used, !!e.agentId, at))
    }
    if (!e.agentId) {
      isTurnRunning = false
      await lowerFlag($)
      const now = await $.clock.now()
      seen.turnComplete = now
      stirredAt = now
      await update($, stats, s => ({ ...s, turns: s.turns + 1 }))
      await update($, breaks, b => ({ ...b, lastActive: now }))
      await saveNeeds($, gain(await currentNeeds($), { food: 3 }))
      const isOk = e.reason === 'answer' && !e.isAborted
      // Context first, so the new segment's shoreline is up to date.
      await refreshContext($, undefined, true)
      await feedFire($, used?.model)
      const tidy = (await read($, turnWork)).length ? 'tidy' : undefined
      if (isOk && cfg.longMs > 0 && e.durationMs >= cfg.longMs) {
        await claimCrab($, 'done')
        if (!(await holdUp($, 'done', { time: fmtDuration(e.durationMs), ...(tidy ? { first: tidy } : {}) }))) {
          await react($, 'wave', WAVE_MS, tidy)
          await say($, 'long', false, fmtDuration(e.durationMs))
        }
        $.ui.toast(`Done after ${fmtDuration(e.durationMs)}.`)
        if (!(await read($, isSoundOff))) void $.audio.play({ asset: CHIRP }, { gain: 0.5 }).catch(() => undefined)
      } else {
        await react($, isOk ? 'cheer' : 'daze', REACT_MS, tidy)
      }
      await checkBreak($)
      if (petMood(await currentNeeds($)) === 'grumpy') await say($, 'grumpy')
      if (isOk && isCleanStop) await hintCompact($)
      if (isOk) await suggestCompact($)
      isCleanStop = false
      await keepAshore($)
    } else {
      lookAtLines($)
    }
    return next(e)
  })

  // Fires during a turn too, so a long turn raises the tide, and the sea moves with it at once.
  on('session.measure', async ($, e, next) => {
    seen.measure = await $.clock.now()
    // The context moved: a reply came. A limit window ticking on, with nobody here, is no sign of life.
    if (e.changed?.includes('context')) stirredAt = seen.measure
    const before = await read($, tide)
    // The whole event's figures: on some surfaces the poll answers nothing, and these are all there is.
    await refreshContext($, figuresOf(e))
    const after = await read($, tide)
    // A reply in the main conversation changes its context: the cache was just used. A context that grew
    // between turns says the same, where a surface reports its turns late or not at all.
    // Two sizes from the same source only: a count made here and a measured size differ by the estimate alone.
    const hasGrown = !!before && !!after && !!before.isCounted === !!after.isCounted && after.tokens > before.tokens
    if (e.changed?.includes('context') && (isTurnRunning || hasGrown)) await feedFire($)
    return next(e)
  })

  // The bottle: the log joins whatever the summarizer was told, and never replaces it.
  on('session.compact', async ($, e, next) => {
    const note = e.agentId ? '' : await bottleNote($)
    const result = await next(note ? { ...e, instructions: e.instructions ? `${e.instructions}\n\n${note}` : note } : e)
    // A precompute only prepares one: nothing has been compacted yet.
    const isCompacted = !e.agentId && e.trigger !== 'precompute' && result.skip === undefined
    if (isCompacted) {
      await update($, plantedSign, () => null)
      // A new conversation to cache: the old fire is out, and the next prompt lights a new one.
      const now = await $.clock.now()
      await update($, cache, (c): Cache => (c ? { ...c, at: now - c.ttlMs, nudged: true, isCompacted: true, fire: 'ashes' } : c))
      await keepCache($)
      await tendFire($)
      $.clock.after(EBB_MS, () => void ebbTide($))
    }
    if (isCompacted && note) {
      const until = (await $.clock.now()) + BOTTLE_MS
      await update($, bottleUntil, () => until)
      $.clock.after(BOTTLE_MS, () => {
        void update($, bottleUntil, u => (u <= until ? 0 : u))
      })
      await say($, 'bottle', true)
    }
    return result
  })

  // /clear starts a new conversation in the same process, and no session.start says so.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await update($, logbook, () => EMPTY_LOG)
      await update($, plantedSign, () => null)
      await update($, signQueue, () => [])
      await update($, bottleUntil, () => 0)
      await update($, turnWork, () => [])
      await update($, contextWarned, () => false)
      await update($, contextHinted, () => false)
      // A new conversation: the sea goes all the way out until its first reply measures it.
      await update($, tide, () => null)
      // A new conversation costs from nothing again.
      await update($, spend, () => EMPTY_SPEND)
      await update($, cache, () => null)
      await update($, circles, () => NO_CIRCLES)
      await keepCache($)
      compactTip = { isShown: false, tries: 0 }
      $.clock.after(CLEAR_MS, async () => {
        await loadChoices($, options)
        await saveNeeds($, await currentNeeds($))
        await startSegment($)
        // What the conversation just cleared left open is the first thing the new one may want.
        await washAshore($)
      })
    } else if (rover) {
      await leaveBeach($)
    }
    return next(e)
  })

  // A permission dialog is about to ask you: the newest call of that tool, in that loop, is the one waiting.
  on('classic.PermissionRequest', async ($, e, next) => {
    const agentId = e.agent_id ?? null
    const call = [...waiting].reverse().find(([, c]) => c.tool === e.tool_name && c.agentId === agentId)
    await raiseFlag($, call?.[0] ?? `ask:${e.tool_name}`, needsLine(e.tool_name, !!agentId))
    return next(e)
  })

  // Claude Code's own "needs your permission" notice, for an ask no dialog hook saw.
  on('classic.Notification', async ($, e, next) => {
    if (/permission/i.test(e.notification_type) && !(await read($, needsYou))) await raiseFlag($, 'notice', 'needs you')
    return next(e)
  })

  // A foreground command shows its progress once it runs: you said yes, so the flag comes down.
  // Drawing is pure, so the flag comes down from a timer just after, not from the draw itself.
  on('ui.render', { component: 'ToolProgress' }, async ($, e, next) => {
    const id = String((e.props as { tool_use_id?: unknown }).tool_use_id ?? '')
    if (id && (await read($, needsYou))?.id === id) $.clock.after(0, () => void lowerFlag($, id))
    return next(e)
  })

  // You sent a message: it stops, a "!" pops up, and it turns toward you. The day's first also gets today's theme.
  on('prompt.submit', async ($, e, next) => {
    if (!e.isMeta && !e.command) {
      stirredAt = await $.clock.now()
      await lowerFlag($)
      await update($, signQueue, () => [])
      const wasAway = !!(await read($, crabAway))
      await claimCrab($, 'person')
      if (!wasAway) await startSegment($, { hold: { pose: 'notice', ms: NOTICE_MS } })
      await greet($)
    }
    return next(e)
  })

  // Counts every call, mirrors the main conversation's tools with a prop, and reacts
  // to commits, tests and builds once the shell answers. The result goes back untouched.
  // Claude waiting for you on a call: a question, a plan to approve, or a permission the dialog asks for
  // (classic.PermissionRequest below). The flag comes down when the call goes on, however it ends.
  on('tool.call', async ($, e, next) => {
    const id = String((e as { tool_use_id?: unknown }).tool_use_id ?? '')
    if (!id) return watchTool($, e, next)
    waiting.set(id, { tool: e.tool, agentId: e.agentId ?? null })
    if (!e.agentId && ASKS_YOU.has(e.tool)) await raiseFlag($, id, needsLine(e.tool))
    try {
      return await watchTool($, e, next)
    } finally {
      waiting.delete(id)
      // Raised for this call, or for its tool when the dialog could not tell which call.
      const flag = await read($, needsYou)
      if (flag && (flag.id === id || flag.id === `ask:${e.tool}` || flag.id === 'notice')) await lowerFlag($, flag.id)
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, isHidden))) return next(e)
    const { value: flow } = await $.state.get(savvyFlow)
    if (flow) return next(e)
    if (await isTankUp($)) return next(e)

    // Other mods' bands stay, drawn above the crab. The engine's own placeholder
    // is never nested: the desktop drops a band that nests it.
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const above = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null

    const v = await view($, e.props.isWorking)
    const b = await read($, bubble)
    // Newer Claude Code lets the person collapse the band: the tree is still asked for, and none of it shows.
    const isCollapsed = (e.props as { isCollapsed?: boolean }).isCollapsed === true

    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const care = (key: Care, label: string) => <Button key={`crab-${key}`} label={label} plain onPress={() => void doCare($, key)} />
    const buttons = [
      v.isDue ? <Button key="crab-snooze" label="Snooze" plain onPress={() => snooze($)} /> : null,
      care('feed', '🍤'),
      care('play', '🎾'),
      care('pet', '✋'),
    ]

    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      const width = stripWidth(e.props.bodyColumns, v.isDue, e.surface)
      lastWidth = width
      lastBand = { surface: e.surface, columns: e.props.bodyColumns, viewport: e.viewport?.columns, width }
      // Collapsed, nothing of the tree is on screen: no heartbeat for a picture nobody sees.
      if (e.surface === 'vscode' && !isCollapsed) {
        pictureAt = v.now
        startPulse($, v.now)
      }
      const pic = pulsed(e.surface, SCENE_H)
      // A plain image, not the hover-capable frame: that frame paints a solid box behind the crab.
      const scene = sceneOf('band', e.surface, v, b, await read($, turnWork), width, { fill: true }, pic.keepMs)
      // No wrapping: a row wraps by default, and the image starts out wider than any row.
      return (
        <Box flexDirection="column">
          {above}
          <Box flexDirection="row" flexWrap="nowrap" alignItems="flex-end" gap={1}>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Svg source={scene} alt={v.alt} height={pic.height} />
            </Box>
            <Box flexDirection="row" flexShrink={0} gap={1}>
              {buttons}
            </Box>
          </Box>
        </Box>
      )
    }

    if ('Raster' in ui) {
      const { Raster } = ui
      const size = { columns: terminalColumns(e.props.bodyColumns, v.isDue), rows: STRIP_ROWS }
      lastWidth = stripWidth(e.props.bodyColumns, v.isDue)
      lastBand = { surface: e.surface, columns: e.props.bodyColumns, viewport: e.viewport?.columns, width: lastWidth }
      // Collapsed, it is drawn this once and not repainted four times a second behind the fold.
      if (isCollapsed) rasters.delete(e.requestId)
      else {
        rasters.set(e.requestId, size)
        startPainting($)
      }
      return (
        <Box flexDirection="column">
          {above}
          <Box flexDirection="row" alignItems="flex-end" gap={1}>
            <Raster key={RASTER} {...size} cells={await beachFor($, v, size)} />
            <Box flexDirection="row" gap={1}>
              {buttons}
            </Box>
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        {above}
        <Box flexDirection="row" justifyContent="flex-end" gap={1}>
          {b && b.until > v.now ? <Text italic dimColor>“{b.text}”</Text> : null}
          <Text dimColor>{TERMINAL_GLYPH[v.mood]}</Text>
          <Text color={v.look.tiredness === 'sweaty' ? 'red' : CLAY}>▣</Text>
          {buttons}
        </Box>
      </Box>
    )
  })

  // Closing the tank with its mark brings the crab back above the prompt.
  on('ui.close', async ($, e, next) => {
    if (isClosedByYou(e)) await setTank($, false)
    return next(e)
  })

  // The tank: the same beach, bigger and with more sky, and the care buttons under it.
  on('ui.render', { component: 'Pane', requestId: TANK }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    if (await read($, isHidden)) return <Text dimColor>Crab buddy is hiding. /crab on brings it back.</Text>
    tankSeat = { placement: e.props.placement, columns: e.props.bodyColumns }

    const v = await view($, isTurnRunning)
    const b = await read($, bubble)
    const care = (key: Care, label: string) => <Button key={`crab-${key}`} label={label} plain onPress={() => void doCare($, key)} />
    const buttons = [
      v.isDue ? <Button key="crab-snooze" label="Snooze" plain onPress={() => snooze($)} /> : null,
      care('feed', '🍤'),
      care('play', '🎾'),
      care('pet', '✋'),
    ]

    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      const t = tankSize(e.props.bodyColumns, e.props.placement)
      lastWidth = t.sceneWidth
      if (e.surface === 'vscode') {
        pictureAt = v.now
        startPulse($, v.now)
      }
      const pic = pulsed(e.surface, t.height)
      return (
        <Box flexDirection="column" gap={1}>
          <Svg source={sceneOf('tank', e.surface, v, b, await read($, turnWork), t.sceneWidth, { height: t.sceneHeight }, pic.keepMs)} alt={v.alt} width={t.width} height={pic.height} />
          <Box flexDirection="row" justifyContent="center" gap={1}>
            {buttons}
          </Box>
        </Box>
      )
    }

    if ('Raster' in ui) {
      const { Raster } = ui
      const size = { columns: Math.max(20, e.props.bodyColumns), rows: terminalTankRows(e.props.scroll.bodyRows, e.props.placement) }
      lastWidth = size.columns * 8
      rasters.set(TANK, size)
      startPainting($)
      return (
        <Box flexDirection="column">
          <Raster key={RASTER} {...size} cells={await beachFor($, v, size)} />
          <Box flexDirection="row" gap={1}>
            {buttons}
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        {b && b.until > v.now ? <Text italic dimColor>“{b.text}”</Text> : null}
        <Box flexDirection="row" gap={1}>
          <Text dimColor>{TERMINAL_GLYPH[v.mood]}</Text>
          <Text color={v.look.tiredness === 'sweaty' ? 'red' : CLAY}>▣</Text>
          {buttons}
        </Box>
      </Box>
    )
  })

}
