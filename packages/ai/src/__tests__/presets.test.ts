import { describe, expect, it } from "vitest";
import { CV_PRESETS, getCvPresetByKey } from "../cv/presets";

describe("CV_PRESETS", () => {
  it("provides three zero-token preset profiles with complete section reviews", () => {
    expect(CV_PRESETS).toHaveLength(3);

    const seenKeys = new Set<string>();
    for (const preset of CV_PRESETS) {
      expect(seenKeys.has(preset.key)).toBe(false);
      seenKeys.add(preset.key);
      expect(preset.rawText.trim().length).toBeGreaterThanOrEqual(120);
      expect(preset.parsedProfile.skills.length).toBeGreaterThan(0);
      expect(preset.review.overall_score).toBeGreaterThanOrEqual(0);
      expect(preset.review.overall_score).toBeLessThanOrEqual(100);
      expect(preset.review.sections.profile_contact.score).toBeGreaterThan(0);
      expect(preset.review.sections.work_experience.score).toBeGreaterThan(0);
      expect(preset.review.sections.education_achievements.score).toBeGreaterThan(0);
      expect(preset.review.sections.skills_target_fit.score).toBeGreaterThan(0);
    }
  });

  it("looks up presets case-insensitively and returns null for unknown keys", () => {
    expect(getCvPresetByKey("FRONTEND-INTERN")?.key).toBe("frontend-intern");
    expect(getCvPresetByKey(" data-analyst ")?.targetRole).toBe("Data Analyst");
    expect(getCvPresetByKey("uiux-design")?.key).toBe("uiux-design");
    expect(getCvPresetByKey("unknown-preset")).toBeNull();
  });
});
