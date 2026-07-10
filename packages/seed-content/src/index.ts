/**
 * Typed loaders for the "Ashes of the Old Watch" seed adventure (§22).
 *
 * JSON files are the source of truth; these loaders parse them into the shared
 * domain types so the API and engine consume strongly-typed content.
 */

import { createRequire } from "node:module";
import type {
  Ancestry,
  Archetype,
  AttackDef,
  EncounterCreaturePlacement,
  IntensityLevel,
  SafetyProfile,
  StoryBeat,
  TerrainKind,
  ToneMode,
} from "@epicweaver/shared-types";

const require = createRequire(import.meta.url);

const adventureJson = require("../ashes-of-old-watch/adventure.json") as AdventureFile;
const archetypesJson = require("../ashes-of-old-watch/archetypes.json") as { archetypes: Archetype[] };
const ancestriesJson = require("../ashes-of-old-watch/ancestries.json") as { ancestries: Ancestry[] };
const creaturesJson = require("../ashes-of-old-watch/creatures.json") as { creatures: SeedCreature[] };
const mapJson = require("../ashes-of-old-watch/map.json") as SeedMap;
const encounterJson = require("../ashes-of-old-watch/encounter.json") as SeedEncounter;
const worldJson = require("../ashes-of-old-watch/world.json") as WorldContent;

export interface AdventureFile {
  id: string;
  title: string;
  tone: ToneMode;
  bible: {
    title: string;
    tone: ToneMode;
    startingLocation: string;
    world: string;
    mainConflict: string;
    antagonist: string;
    improvisationBoundaries: string[];
    safetyNotes: string;
  };
  spine: StoryBeat[];
  safetyProfile: SafetyProfile;
}

export interface SeedCreature {
  key: string;
  name: string;
  kind: "npc" | "enemy" | "boss";
  baseHp: number;
  defense: number;
  movement: number;
  attack: AttackDef;
  abilities: Archetype["abilities"];
  tactics?: string;
}

export interface SeedMap {
  id: string;
  gridW: number;
  gridH: number;
  entryZone: Array<{ x: number; y: number }>;
  cache: { x: number; y: number };
  terrain: Array<{ x: number; y: number; kind: TerrainKind }>;
}

export interface SeedEncounter {
  id: string;
  name: string;
  mapTemplateId: string;
  hook: string;
  placements: EncounterCreaturePlacement[];
  clue: string;
  secret: string;
  twist: string;
  possibleEndings: string[];
}

/** A tactical grid attached to a world location (no id/cache; those are content-local). */
export interface WorldMap {
  gridW: number;
  gridH: number;
  entryZone: Array<{ x: number; y: number }>;
  terrain: Array<{ x: number; y: number; kind: TerrainKind }>;
}

/** One node in the world/region graph: a place with its own grid + exits. */
export interface WorldLocation {
  key: string;
  name: string;
  blurb: string;
  /** Keys of directly reachable locations (travel edges). */
  connections: string[];
  map: WorldMap;
  /** Foes to spawn when a fight starts here; absent = a peaceful location. */
  encounter?: { placements: EncounterCreaturePlacement[] };
}

/** The Tier-1 world graph: connected locations, each a Tier-2 tactical scene. */
export interface WorldContent {
  id: string;
  start: string;
  locations: WorldLocation[];
}

export const ashesAdventure: AdventureFile = adventureJson;
export const ashesArchetypes: Archetype[] = archetypesJson.archetypes;
export const ashesAncestries: Ancestry[] = ancestriesJson.ancestries;
export const ashesCreatures: SeedCreature[] = creaturesJson.creatures;
export const ashesMap: SeedMap = mapJson;
export const ashesEncounter: SeedEncounter = encounterJson;
export const ashesWorld: WorldContent = worldJson;

export const ASHES_ADVENTURE_ID = "ashes-of-old-watch";

/** Hidden facts that must never leak into public narration (§17.5, §23.3). */
export function hiddenFacts(): string[] {
  return [ashesEncounter.secret];
}

/** Validate intensity levels used in the safety profile. */
export function isIntensityLevel(value: string): value is IntensityLevel {
  return value === "none" || value === "low" || value === "medium" || value === "high";
}
