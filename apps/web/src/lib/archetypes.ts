/**
 * Starter archetype display metadata for the join screen (§22.3).
 * Mirrors packages/seed-content; the server is authoritative for stats.
 */
export interface ArchetypeChoice {
  key: string;
  name: string;
  blurb: string;
}

export const ARCHETYPES: ArchetypeChoice[] = [
  {
    key: "guardian",
    name: "Guardian",
    blurb: "A stalwart, oath-bound protector who shields allies and breaks through defenses.",
  },
  {
    key: "ember_adept",
    name: "Ember Adept",
    blurb: "A fire-touched scholar hurling bolts and bursts of cinder.",
  },
  {
    key: "frost_adept",
    name: "Frost Adept",
    blurb: "A cold-willed mage who freezes foes in place with rime and shard.",
  },
  {
    key: "ranger",
    name: "Ranger",
    blurb: "A keen-eyed archer who marks prey and looses arrows from afar.",
  },
  {
    key: "shadow_scout",
    name: "Shadow Scout",
    blurb: "A swift skirmisher who strikes from hiding and slips through cover.",
  },
  {
    key: "rogue",
    name: "Rogue",
    blurb: "A cunning opportunist who backstabs from the flank and vanishes.",
  },
  {
    key: "warden",
    name: "Warden",
    blurb: "A nature-bound healer who mends wounds and snares foes with vines.",
  },
];
