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
    key: "bladebound_guardian",
    name: "Bladebound Guardian",
    blurb: "A stalwart protector who shields allies and breaks through defenses.",
  },
  {
    key: "ember_adept",
    name: "Ember Adept",
    blurb: "A fire-touched scholar hurling bolts and bursts of cinder.",
  },
  {
    key: "shadow_scout",
    name: "Shadow Scout",
    blurb: "A swift skirmisher who strikes from hiding and slips through cover.",
  },
  {
    key: "wildsong_warden",
    name: "Wildsong Warden",
    blurb: "A nature-bound healer who mends wounds and snares foes with vines.",
  },
];
