import { describe, expect, it } from 'vitest';
import { BubbleNet } from '../../src/fish/BubbleNet.js';
import { FishSchool, defaultFishSchoolParams } from '../../src/fish/FishSchool.js';
import { SeededRandom } from '../../src/core/SeededRandom.js';
import { floorHeight, reefSiteSpecs } from '../../src/ocean/Seafloor.js';
import { REEF_PLANT_TYPES } from '../../src/render/ReefEcosystemView.js';

describe('reef ecosystem contract', () => {
  it('provides at least ten distinct plant silhouettes across four raised reef sites', () => {
    expect(new Set(REEF_PLANT_TYPES).size).toBeGreaterThanOrEqual(10);
    expect(reefSiteSpecs()).toHaveLength(4);
    for (const site of reefSiteSpecs()) {
      expect(floorHeight(site.x, site.z)).toBeGreaterThan(-90);
    }
  });

  it('keeps most fish in reef habitats instead of clustering every fish around the player', () => {
    const school = new FishSchool(defaultFishSchoolParams(120, true), new BubbleNet(), new SeededRandom(7));
    const reefFish = school.vehicles.filter((_, i) => school.isReefFish(i));
    const ornateFish = school.vehicles.filter((_, i) => school.isOrnateReefFish(i));
    const meanDistance = reefFish.reduce((sum, fish) => sum + Math.hypot(fish.position.x, fish.position.z), 0) / reefFish.length;

    expect(reefFish).toHaveLength(80);
    expect(ornateFish.length).toBeGreaterThan(35);
    expect(meanDistance).toBeGreaterThan(70);
  });
});
