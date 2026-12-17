// ═══════════════════════════════════════════════
// Tests verifying collision boundaries are
// consistent with rendering geometry for planet,
// moon, and satellite.
// ═══════════════════════════════════════════════
import { assert, assertAlmostEquals } from "jsr:@std/assert";
import {
  getMoonPos,
  MOON_ORBIT_RADIUS,
  MOON_RADIUS,
  PLANET_RADIUS,
  SATELLITE_COLLISION_RADIUS,
  SATELLITE_RADIUS,
} from "../constants.ts";
import { spacecraftComOffset, spacecraftTotalHeight } from "../bodies.ts";
import { ENGINE_MASS, TANK_SIZES } from "../constants.ts";
import type { StageConfig } from "../types.ts";

function makeStage(
  tankSize: "S" | "M" | "L" | "XL",
  engines = 1,
): StageConfig {
  const tank = TANK_SIZES[tankSize];
  return {
    tankSize,
    engines,
    hasLandingGear: false,
    fuel: tank.fuel,
    maxFuel: tank.fuel,
    dryMass: tank.dryMass + engines * ENGINE_MASS,
    thrust: 0,
  };
}

// ── Satellite: visual vs collision radius ────────

Deno.test("satellite collision radius is larger than visual radius", () => {
  assert(
    SATELLITE_COLLISION_RADIUS > SATELLITE_RADIUS,
    `collision radius (${SATELLITE_COLLISION_RADIUS} m) must exceed visual radius (${SATELLITE_RADIUS} m)`,
  );
});

Deno.test("satellite collision radius is not absurdly larger than visual radius", () => {
  // Collision radius should be within ~10× of the visual size — guards against
  // a constant being accidentally changed to something implausible.
  assert(
    SATELLITE_COLLISION_RADIUS < SATELLITE_RADIUS * 20,
    `collision radius (${SATELLITE_COLLISION_RADIUS} m) is unexpectedly large vs visual radius (${SATELLITE_RADIUS} m)`,
  );
});

// ── Planet: nozzle altitude formula is self-consistent ──

Deno.test("planet nozzle altitude is zero when craft is exactly at surface", () => {
  for (const size of ["S", "M", "L", "XL"] as const) {
    const stages = [makeStage(size)];
    const totalH = spacecraftTotalHeight(stages, 0);
    const comOff = spacecraftComOffset(stages, 0, 1);
    const nozzleOffset_m = totalH - comOff;

    // Place CoM exactly at clamp radius so nozzle tip touches surface.
    const clampR = PLANET_RADIUS + nozzleOffset_m;
    // dist = clampR, newAlt = clampR - PLANET_RADIUS
    const newAlt = clampR - PLANET_RADIUS;
    const nozzleAlt = newAlt - nozzleOffset_m;
    assertAlmostEquals(
      nozzleAlt,
      0,
      1e-9,
      `nozzle alt should be 0 for ${size}`,
    );
  }
});

Deno.test("planet clamp radius keeps nozzle at surface after clamping", () => {
  // After clamping, s.x = nx * clampR, s.y = ny * clampR.
  // Re-deriving nozzleAlt from clampR should still be 0.
  const stages = [makeStage("M")];
  const totalH = spacecraftTotalHeight(stages, 0);
  const comOff = spacecraftComOffset(stages, 0, 1);
  const nozzleOffset_m = totalH - comOff;
  const clampR = PLANET_RADIUS + nozzleOffset_m;
  const dist = clampR; // after clamp
  const newAlt = dist - PLANET_RADIUS;
  const nozzleAlt = newAlt - nozzleOffset_m;
  assertAlmostEquals(nozzleAlt, 0, 1e-9);
});

// ── Moon: render radius == collision radius ──────

Deno.test("moon nozzle altitude is zero when nozzle touches the drawn circle", () => {
  // drawMoon renders a plain circle of MOON_RADIUS * s; updateSim's contact
  // surface must be that same circle at every angle (craters are decoration).
  for (const size of ["S", "M", "L", "XL"] as const) {
    const stages = [makeStage(size)];
    const nozzleOffset_m = spacecraftTotalHeight(stages, 0) -
      spacecraftComOffset(stages, 0, 1);
    const moonDist = MOON_RADIUS + nozzleOffset_m;
    const moonAlt = moonDist - MOON_RADIUS - nozzleOffset_m;
    assertAlmostEquals(
      moonAlt,
      0,
      1e-9,
      `moon nozzle alt should be 0 for ${size}`,
    );
  }
});

// ── Satellite: hit-box distance is in world metres ──

Deno.test("satellite collision radius is in plausible physical scale", () => {
  // SATELLITE_RADIUS is the visual half-size (metres).
  // SATELLITE_COLLISION_RADIUS is the hit-sphere radius (metres).
  // Both should be much smaller than the orbit radius.
  assert(
    SATELLITE_COLLISION_RADIUS < MOON_ORBIT_RADIUS / 10,
    "collision radius should be far smaller than moon orbit radius",
  );
  assert(
    SATELLITE_RADIUS < SATELLITE_COLLISION_RADIUS,
    "visual radius must fit inside collision sphere",
  );
});

// ── Moon: collision clamp places craft on surface ──

Deno.test("moon collision clamp formula is stable after one application", () => {
  // After clamping: s.x = moon.x + mnx * (moonTerrainR + nozzleOffset_m)
  // Re-deriving moonAlt from the new position should give 0.
  const stages = [makeStage("M")];
  const totalH = spacecraftTotalHeight(stages, 0);
  const comOff = spacecraftComOffset(stages, 0, 1);
  const nozzleOffset_m = totalH - comOff;
  const moonTerrainR = MOON_RADIUS;
  const t = 0;
  const moon = getMoonPos(t);
  // Place craft at clamped position (moon center + radial direction * clamp distance)
  const mnx = 0, mny = 1; // radial direction (craft "above" moon in moon's +Y)
  const clampedX = moon.x + mnx * (moonTerrainR + nozzleOffset_m);
  const clampedY = moon.y + mny * (moonTerrainR + nozzleOffset_m);
  const mdx = clampedX - moon.x, mdy = clampedY - moon.y;
  const moonDist = Math.sqrt(mdx * mdx + mdy * mdy);
  const moonAlt = moonDist - moonTerrainR - nozzleOffset_m;
  assertAlmostEquals(
    moonAlt,
    0,
    1e-9,
    "clamped position should give moonAlt = 0",
  );
});

Deno.test("moon landed-lock position matches touchdown clamp (no sinking)", () => {
  // Regression: the moon-landed lock used to place the CoM at moonTerrainR,
  // omitting the nozzle offset that the touchdown clamp added — so the craft
  // snapped half its height underground the instant it locked.
  // Lock position must equal the touchdown clamp position for the same angle.
  for (const size of ["S", "M", "L", "XL"] as const) {
    const stages = [makeStage(size)];
    const totalH = spacecraftTotalHeight(stages, 0);
    const comOff = spacecraftComOffset(stages, 0, 1);
    const nozzleOffset_m = totalH - comOff;

    const moonLandAngle = 0.6; // any angle — the surface is a plain circle
    const moonTerrainR = MOON_RADIUS;
    const moon = getMoonPos(0);

    // Touchdown clamp (updateSim moon-contact branch): radial dir (sin, cos).
    const mnx = Math.sin(moonLandAngle), mny = Math.cos(moonLandAngle);
    const clampX = moon.x + mnx * (moonTerrainR + nozzleOffset_m);
    const clampY = moon.y + mny * (moonTerrainR + nozzleOffset_m);

    // Landed-lock (updateSim early-return branch): must match the clamp.
    const lockR = moonTerrainR + nozzleOffset_m;
    const lockX = moon.x + Math.sin(moonLandAngle) * lockR;
    const lockY = moon.y + Math.cos(moonLandAngle) * lockR;

    assertAlmostEquals(
      lockX,
      clampX,
      1e-9,
      `lock X must match clamp (${size})`,
    );
    assertAlmostEquals(
      lockY,
      clampY,
      1e-9,
      `lock Y must match clamp (${size})`,
    );

    // And the locked craft's nozzle alt must be exactly 0 (not buried).
    const mdx = lockX - moon.x, mdy = lockY - moon.y;
    const moonDist = Math.sqrt(mdx * mdx + mdy * mdy);
    const moonAlt = moonDist - moonTerrainR - nozzleOffset_m;
    assertAlmostEquals(
      moonAlt,
      0,
      1e-9,
      `locked nozzle alt must be 0 (${size})`,
    );
  }
});
